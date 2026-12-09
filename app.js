// RG Jour J (iPhone) : la journée préparée dans RG sur le Mac, reçue par
// AirDrop, consultable hors connexion ; main courante saisie sur place et
// renvoyée au Mac par AirDrop (« Sync »). Aucune donnée ne quitte l'iPhone
// autrement que par un fichier que vous partagez vous-même.
'use strict'
const VERSION_APP = '1.2.1'
const CLE = 'rg-jourj'

// ---------- État (enregistré dans l'iPhone) ----------
let etat = { donnees: null, messages: [], service: 'Général', severite: 'info', plages: [], supprimees: [], pointageAEnvoyer: false, dispos: null, options: [], disposOuvert: false }
try {
  const s = JSON.parse(localStorage.getItem(CLE) || 'null')
  if (s) etat = { ...etat, ...s }
} catch (e) {}
const sauver = () => {
  try {
    localStorage.setItem(CLE, JSON.stringify(etat))
  } catch (e) {
    toast("Impossible d'enregistrer sur l'iPhone (mémoire pleine ?)")
  }
}

const $ = (s) => document.querySelector(s)
const el = (tag, attrs = {}, ...enfants) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v
    else if (k === 'style') n.style.cssText = v
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v)
  }
  for (const e of enfants.flat()) if (e !== null && e !== undefined && e !== false) n.append(e.nodeType ? e : document.createTextNode(e))
  return n
}
const pad = (n) => String(n).padStart(2, '0')
const isoMaintenant = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const heure = (iso) => {
  const [h, m] = iso.slice(11, 16).split(':')
  return m === '00' ? `${Number(h)} h` : `${Number(h)} h ${m}`
}
const fin = (x) => heure(x.fin) + (x.fin.slice(0, 10) > x.debut.slice(0, 10) ? ' (+1)' : '')
const telLien = (t) => 'tel:' + String(t || '').replace(/[^\d+]/g, '')
const nouvelId = (pre = 'jrn') => pre + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

let minuterieToast = null
function toast(t) {
  const n = $('#toast')
  n.textContent = t
  n.hidden = false
  clearTimeout(minuterieToast)
  minuterieToast = setTimeout(() => (n.hidden = true), 3500)
}

// ---------- Chargement d'une journée ----------
async function charger(fichier) {
  let d
  try {
    d = JSON.parse(await fichier.text())
  } catch (e) {
    return toast("Ce fichier n'est pas lisible.")
  }
  if (d.format === 'rg-dispos') return chargerDispos(d)
  if (d.format !== 'rg-jourj') return toast("Ce fichier ne vient pas de RG (Jour J → Préparer l'iPhone, ou Bureau → Mes dispos → iPhone).")
  const memeProjet = etat.donnees && etat.donnees.projet.id === d.projet.id
  const nonEnvoyes = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte)
  const pointageNonEnvoye = etat.pointageAEnvoyer && !memeProjet
  if (!memeProjet && (nonEnvoyes.length || pointageNonEnvoye) && !confirm(`Des ${nonEnvoyes.length ? 'messages' : ''}${nonEnvoyes.length && pointageNonEnvoye ? ' et des ' : ''}${pointageNonEnvoye ? 'heures pointées' : ''} de « ${etat.donnees.projet.nom} » n'ont pas été envoyés au Mac. Les remplacer quand même ?`)) return
  // Messages : ceux du Mac + ceux saisis ici (même projet), sans doublon
  const parId = new Map()
  for (const m of d.messages || []) parId.set(m.id, { ...m, origine: 'mac' })
  if (memeProjet) for (const m of etat.messages) if (m.origine === 'iphone') parId.set(m.id, m)
  etat.donnees = d
  etat.messages = [...parId.values()]
  // Pointage : celui du Mac, sauf si des heures saisies ici (même projet) n'ont pas encore été envoyées
  if (!(memeProjet && etat.pointageAEnvoyer)) {
    etat.plages = (d.pointage?.plages || []).map((x) => ({ ...x }))
    etat.supprimees = []
    etat.pointageAEnvoyer = false
  }
  if (!d.services.some((s) => s.nom === etat.service)) etat.service = d.services[0]?.nom || 'Général'
  sauver()
  fermerMenu()
  toast(`Journée chargée : ${d.projet.nom}`)
  afficher()
}
document.querySelectorAll('[data-charger]').forEach((i) =>
  i.addEventListener('change', (ev) => {
    const f = ev.target.files?.[0]
    ev.target.value = ''
    if (f) charger(f)
  }),
)

// ---------- Sync : fichier de la main courante à renvoyer au Mac ----------
async function synchroniser() {
  const d = etat.donnees
  const miens = d ? etat.messages.filter((m) => m.origine === 'iphone') : []
  const completes = d ? etat.plages.filter((x) => x.fin) : []
  const enCours = d ? etat.plages.length - completes.length : 0
  const pointage = !!d && etat.pointageAEnvoyer
  const options = etat.options
  if (!miens.length && !pointage && !options.length) return toast("Rien à envoyer : aucun message, pointage ni option saisi sur l'iPhone.")
  if (enCours && !confirm(`${enCours} pointage(s) sans heure de départ ne seront pas envoyés. Continuer ?`)) return
  const contenu = JSON.stringify({
    format: 'rg-jourj-retour',
    version: 1,
    projet: d ? d.projet : null,
    jour: d ? d.jour : null,
    exporteLe: new Date().toISOString(),
    messages: miens.map(({ id, quand, service, severite, texte, cree }) => ({ id, quand, service, severite, texte, cree })),
    pointage: pointage ? { plages: completes, supprimees: etat.supprimees } : null,
    options: options.map(({ id, debut, fin, organisme, contact, tel, libelle, notes, cree }) => ({ id, debut, fin, organisme, contact, tel, libelle, notes, cree })),
  }, null, 1)
  const propre = (d ? d.projet.nom : 'Options').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w() -]+/g, '-').replace(/-+/g, '-').trim()
  const nom = `RG iPhone - ${propre} - ${isoMaintenant().replace('T', ' ').replace(':', 'h')}.json`
  const fichier = new File([contenu], nom, { type: 'application/json' })
  try {
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
      await navigator.share({ files: [fichier], title: 'RG Jour J' })
    } else {
      const a = el('a', { href: URL.createObjectURL(fichier), download: nom })
      document.body.append(a)
      a.click()
      a.remove()
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return // partage annulé
    return toast("Partage impossible : " + (e.message || e))
  }
  const nbHeures = pointage ? completes.length : 0
  for (const m of miens) m.exporte = true
  for (const o of options) o.exporte = true
  if (pointage && !enCours) etat.pointageAEnvoyer = false
  sauver()
  if (d) {
    afficherMessages()
    afficherHeures()
  }
  afficherDispos()
  const l = [miens.length ? `${miens.length} message(s)` : '', nbHeures ? `${nbHeures} plage(s) d'heures` : '', options.length ? `${options.length} option(s)` : ''].filter(Boolean)
  toast(`Envoyé : ${l.join(', ')}. Sur le Mac : Importer depuis l'iPhone (${options.length && !d ? 'Bureau → Prospection' : 'Main courante, Pointage ou Bureau'}).`)
}

// ---------- Affichage ----------
const VUES = ['maintenant', 'main', 'heures', 'contacts', 'dispos']
const VUES_JOURNEE = ['maintenant', 'main', 'heures', 'contacts']
let vue = 'maintenant'
function changerVue(v) {
  if (!etat.donnees && VUES_JOURNEE.includes(v)) v = 'dispos'
  vue = v
  document.querySelectorAll('#onglets button').forEach((b) => b.classList.toggle('actif', b.dataset.vue === v))
  for (const id of VUES) $('#vue-' + id).hidden = id !== v
  majTitre()
  window.scrollTo(0, 0)
}
document.querySelectorAll('#onglets button').forEach((b) => b.addEventListener('click', () => changerVue(b.dataset.vue)))

function majTitre() {
  const d = etat.donnees
  if (vue === 'dispos') {
    $('#projet-nom').textContent = 'Mes dispos'
    $('#jour-nom').textContent = etat.dispos ? `préparées le ${new Date(etat.dispos.genere).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : 'aucun fichier « dispos » chargé'
  } else if (d) {
    $('#projet-nom').textContent = d.projet.nom
    $('#jour-nom').textContent = d.titreJour
  } else {
    $('#projet-nom').textContent = 'RG Jour J'
    $('#jour-nom').textContent = 'Aucune journée chargée'
  }
}
function afficher() {
  const d = etat.donnees
  const dispos = !!(etat.dispos || etat.options.length || etat.disposOuvert)
  $('#vue-vide').hidden = !!(d || dispos)
  $('#onglets').hidden = !(d || dispos)
  document.querySelectorAll('#onglets button').forEach((b) => (b.hidden = !d && VUES_JOURNEE.includes(b.dataset.vue)))
  $('#version').textContent = `RG Jour J ${VERSION_APP}` + (d ? ` · journée préparée le ${new Date(d.genere).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : '')
  afficherDispos()
  if (!d && !dispos) {
    for (const id of VUES) $('#vue-' + id).hidden = true
    majTitre()
    return
  }
  changerVue(vue)
  if (!d) return
  afficherMaintenant()
  afficherSaisie()
  afficherMessages()
  afficherHeures()
  afficherContacts()
}

function afficherMaintenant() {
  const d = etat.donnees
  if (!d) return
  const now = isoMaintenant()
  const estAujourdhui = now.slice(0, 10) === d.jour
  const passee = d.jour < now.slice(0, 10)
  $('#journee-passee').hidden = !passee
  if (passee) $('#journee-passee-titre').textContent = `Journée passée : ${d.titreJour}`
  $('#horloge').textContent = now.slice(11, 16)
  const etatEvt = (x) => (!estAujourdhui ? '' : x.fin <= now ? 'passe' : x.debut <= now ? 'encours' : '')
  const encours = estAujourdhui ? d.deroule.filter((x) => etatEvt(x) === 'encours' && !x.repas) : []
  const prochain = estAujourdhui ? d.deroule.find((x) => x.debut > now) : null
  const c1 = $('#carte-encours')
  c1.replaceChildren(el('div', { class: 'etiquette' }, 'En ce moment'))
  if (!estAujourdhui) c1.append(el('div', { class: 'petit' }, `Journée du ${d.titreJour} (pas aujourd'hui).`))
  else if (!encours.length) c1.append(el('div', { class: 'petit' }, "Pas d'événement en cours."))
  for (const x of encours) c1.append(el('b', { class: 'grand' }, x.titre), el('div', { class: 'petit' }, `jusqu'à ${fin(x)}${x.lieu ? ' · ' + x.lieu : ''}`))
  const c2 = $('#carte-prochain')
  c2.hidden = !estAujourdhui
  c2.replaceChildren(el('div', { class: 'etiquette' }, 'Prochain'))
  if (prochain) {
    const min = Math.round((new Date(prochain.debut) - new Date()) / 60000)
    const dans = min < 60 ? `dans ${min} min` : `dans ${Math.floor(min / 60)} h${min % 60 ? ' ' + pad(min % 60) : ''}`
    c2.append(el('div', { class: 'compte' }, dans), el('b', { class: 'grand' }, `${heure(prochain.debut)} — ${prochain.titre}`), el('div', { class: 'petit' }, [prochain.lieu, prochain.nb ? prochain.nb + ' pers.' : ''].filter(Boolean).join(' · ')))
  } else c2.append(el('div', { class: 'petit' }, "Plus rien de prévu aujourd'hui."))
  $('#deroule').replaceChildren(
    ...(d.deroule.length ? d.deroule.map((x) =>
      el('div', { class: `ligne ${etatEvt(x)} ${x.repas ? 'repas' : ''}` },
        el('span', { class: 'h' }, `${heure(x.debut)} – ${fin(x)}`),
        el('div', { class: 'corps' }, el('b', {}, x.titre), el('div', { class: 'petit' }, [x.lieu, x.nb ? x.nb + ' pers.' : ''].filter(Boolean).join(' · ')), x.notes ? el('div', { class: 'petit' }, x.notes) : null),
      ),
    ) : [el('div', { class: 'vide' }, 'Rien au planning.')]),
  )
}

const severite = (v) => (etat.donnees?.severites || []).find((s) => s.v === v) || { v, label: v, couleur: '#546e7a' }
const icone = (nom) => (etat.donnees?.services || []).find((s) => s.nom === nom)?.icone || '📝'

function afficherSaisie() {
  const d = etat.donnees
  $('#services').replaceChildren(
    ...d.services.map((s) =>
      el('button', { type: 'button', class: 'service' + (etat.service === s.nom ? ' actif' : ''), onclick: () => { etat.service = s.nom; sauver(); afficherSaisie() } },
        el('span', { class: 'ico' }, s.icone), s.nom),
    ),
  )
  $('#severites').replaceChildren(
    ...d.severites.map((s) =>
      el('button', { type: 'button', class: 'sev' + (etat.severite === s.v ? ' actif' : ''), style: `--c:${s.couleur}`, onclick: () => { etat.severite = s.v; afficherSaisie() } }, s.label),
    ),
  )
}
$('#saisie').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const texte = $('#texte').value.trim()
  if (!texte || !etat.donnees) return
  etat.messages.push({ id: nouvelId(), quand: isoMaintenant(), service: etat.service, severite: etat.severite, texte, cree: new Date().toISOString(), origine: 'iphone', exporte: false })
  etat.severite = 'info'
  sauver()
  $('#texte').value = ''
  $('#texte').blur()
  afficherSaisie()
  afficherMessages()
  toast('Message ajouté')
})

function afficherMessages() {
  const liste = [...etat.messages].sort((a, b) => b.quand.localeCompare(a.quand) || (b.cree || '').localeCompare(a.cree || ''))
  const aEnvoyer = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte).length
  $('#a-envoyer').textContent = aEnvoyer ? `${aEnvoyer} à envoyer au Mac (menu ⋯ → Sync)` : ''
  $('#messages').replaceChildren(
    ...(liste.length ? liste.map((m) => {
      const s = severite(m.severite)
      return el('div', { class: 'ligne message', style: `--c:${s.couleur}` },
        el('span', { class: 'h' }, heure(m.quand)),
        el('span', { class: 'ico' }, icone(m.service)),
        el('div', { class: 'corps' },
          el('div', {}, el('span', { class: 'pastille' }, s.label), el('span', { class: 'petit' }, m.service), m.origine === 'iphone' && !m.exporte ? el('span', { class: 'non-envoye' }, ' ● à envoyer') : null),
          el('div', { class: 'txt' }, m.texte),
        ),
        m.origine === 'iphone' ? el('button', { class: 'suppr', 'aria-label': 'Supprimer', onclick: () => supprimer(m) }, '✕') : null,
      )
    }) : [el('div', { class: 'vide' }, 'Aucun message pour cette journée.')]),
  )
}
function supprimer(m) {
  if (!confirm(m.exporte ? 'Supprimer ce message ? (Déjà envoyé au Mac : il restera dans RG.)' : 'Supprimer ce message ?')) return
  etat.messages = etat.messages.filter((x) => x.id !== m.id)
  sauver()
  afficherMessages()
}

// ---------- Heures réelles (personnel embauché) ----------
// plage : { id, personneId, debut, fin ('' = en cours), pauseMin, evenementId, note } — même format que RG
const duree = (x) => (x.debut && x.fin && x.fin > x.debut ? (new Date(x.fin) - new Date(x.debut)) / 3600000 - (Number(x.pauseMin) || 0) / 60 : 0)
const fmtH = (h) => {
  const m = Math.round(Math.abs(h) * 60)
  return `${Math.floor(m / 60)} h${m % 60 ? ' ' + pad(m % 60) : ''}`
}
const lendemain = (iso) => {
  const d = new Date(iso.slice(0, 10) + 'T12:00')
  d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
// Heure de fin (HH:MM) → ISO ; avant le début = le lendemain
const finDepuisHeure = (debut, hhmm) => (hhmm >= debut.slice(11, 16) ? debut.slice(0, 10) : lendemain(debut)) + 'T' + hhmm
// « Maintenant » ramené au jour préparé (si l'iPhone sert un autre jour, on garde l'heure)
const maintenantDuJour = () => {
  const now = isoMaintenant()
  const d = etat.donnees.jour
  return now.slice(0, 10) === d || now.slice(0, 10) === lendemain(d + 'T00:00') ? now : d + now.slice(10)
}
const plagesDe = (pid) => etat.plages.filter((x) => x.personneId === pid).sort((a, b) => a.debut.localeCompare(b.debut))
function modifie() {
  etat.pointageAEnvoyer = true
  sauver()
  afficherHeures()
}
function depuisPrevu(p) {
  for (const e of p.prevu) etat.plages.push({ id: nouvelId('ptg'), personneId: p.id, debut: e.debut, fin: e.fin, pauseMin: 0, evenementId: e.id, note: '' })
}
function arrivee(p) {
  etat.plages.push({ id: nouvelId('ptg'), personneId: p.id, debut: maintenantDuJour(), fin: '', pauseMin: 0, evenementId: '', note: '' })
  modifie()
  toast(`Arrivée de ${p.nom} à ${maintenantDuJour().slice(11, 16)}`)
}
function depart(x, p) {
  x.fin = finDepuisHeure(x.debut, maintenantDuJour().slice(11, 16))
  modifie()
  toast(`Départ de ${p.nom} à ${x.fin.slice(11, 16)} (${fmtH(duree(x))})`)
}
function supprimerPlage(x) {
  if (!confirm(`Supprimer cette plage (${x.debut.slice(11, 16)}${x.fin ? '–' + x.fin.slice(11, 16) : ', en cours'}) ?`)) return
  etat.plages = etat.plages.filter((y) => y.id !== x.id)
  etat.supprimees.push(x.id)
  modifie()
}
function afficherHeures() {
  const d = etat.donnees
  if (!d) return
  const equipe = d.pointage?.equipe || []
  const max = Number(d.pointage?.dureeMaxJourHeures) || 10
  const lignes = equipe.map((p) => {
    const pl = plagesDe(p.id)
    const hPrevu = p.prevu.reduce((t, e) => t + duree(e), 0)
    const hReel = pl.reduce((t, x) => t + duree(x), 0)
    const ouverte = pl.find((x) => !x.fin)
    const heureInput = (valeur, label, onchange) => el('input', { type: 'time', value: valeur, 'aria-label': label, onchange })
    return el('div', { class: 'carte pointe' + (ouverte ? ' ouverte' : '') },
      el('div', { class: 'tete' },
        el('div', { class: 'corps' }, el('b', {}, p.nom), ' ', el('span', { class: 'petit' }, p.role),
          el('div', { class: 'petit' }, p.prevu.length ? 'Prévu ' + p.prevu.map((e) => `${heure(e.debut)}–${heure(e.fin)}`).join(', ') + ` · ${fmtH(hPrevu)}` : 'Non convoqué au planning')),
        el('div', { class: 'total' }, pl.length ? el('b', {}, fmtH(hReel)) : el('span', { class: 'petit' }, '—'),
          pl.length && p.prevu.length ? el('div', { class: 'petit ecart' }, Math.abs(hReel - hPrevu) < 1 / 120 ? '= prévu' : (hReel > hPrevu ? '+' : '−') + fmtH(hReel - hPrevu)) : null),
      ),
      ...pl.map((x) =>
        el('div', { class: 'plage' },
          heureInput(x.debut.slice(11, 16), 'Arrivée', (ev) => {
            if (!ev.target.value) return
            const finH = x.fin && x.fin.slice(11, 16)
            x.debut = x.debut.slice(0, 10) + 'T' + ev.target.value
            if (finH) x.fin = finDepuisHeure(x.debut, finH)
            modifie()
          }),
          el('span', {}, '–'),
          x.fin
            ? heureInput(x.fin.slice(11, 16), 'Départ', (ev) => { if (ev.target.value) { x.fin = finDepuisHeure(x.debut, ev.target.value); modifie() } })
            : el('button', { type: 'button', class: 'mini principal', onclick: () => depart(x, p) }, 'Départ'),
          x.fin && x.fin.slice(0, 10) > x.debut.slice(0, 10) ? el('span', { class: 'petit' }, '+1') : null,
          el('button', { type: 'button', class: 'suppr-plage', 'aria-label': 'Supprimer la plage', onclick: () => supprimerPlage(x) }, '✕'),
          el('label', { class: 'pause' }, el('input', { type: 'number', inputmode: 'numeric', min: '0', step: '5', value: x.pauseMin || 0, 'aria-label': 'Pause (min)', onchange: (ev) => { x.pauseMin = Math.max(0, Number(ev.target.value) || 0); modifie() } }), el('span', { class: 'petit' }, 'min')),
        ),
      ),
      hReel > max ? el('div', { class: 'alerte' }, `⚠ ${fmtH(hReel)} : plus de ${max} h dans la journée`) : null,
      el('div', { class: 'actions' },
        !ouverte ? el('button', { type: 'button', class: 'mini', onclick: () => arrivee(p) }, '▶ Arrivée') : null,
        !pl.length && p.prevu.length ? el('button', { type: 'button', class: 'mini', onclick: () => { depuisPrevu(p); modifie() } }, '= prévu') : null,
      ),
    )
  })
  const sansPlage = equipe.filter((p) => p.prevu.length && !plagesDe(p.id).length)
  $('#heures-etat').textContent = etat.pointageAEnvoyer ? '● à envoyer au Mac (menu ⋯ → Sync)' : ''
  $('#btn-tous-prevu').hidden = !sansPlage.length
  $('#heures').replaceChildren(...(lignes.length ? lignes : [el('div', { class: 'vide' }, "Personne de l'équipe embauchée ce jour-là.")]))
}
$('#btn-tous-prevu').addEventListener('click', () => {
  const l = (etat.donnees.pointage?.equipe || []).filter((p) => p.prevu.length && !plagesDe(p.id).length)
  if (!l.length) return
  l.forEach(depuisPrevu)
  modifie()
  toast(`${l.length} personne(s) pointée(s) d'après le prévu : corrigez les écarts`)
})

function afficherContacts() {
  const d = etat.donnees
  const groupes = new Map()
  for (const p of d.presents) {
    if (!groupes.has(p.groupe)) groupes.set(p.groupe, [])
    groupes.get(p.groupe).push(p)
  }
  const now = isoMaintenant()
  const estAujourdhui = now.slice(0, 10) === d.jour
  $('#presents').replaceChildren(
    ...(d.presents.length ? [...groupes].flatMap(([g, l]) => [
      el('div', { class: 'groupe' }, g),
      ...l.map((p) =>
        el('div', { class: 'ligne personne' + (estAujourdhui && p.fin <= now ? ' passe' : '') },
          el('div', { class: 'corps' }, el('b', {}, p.nom), ' ', el('span', { class: 'petit' }, p.role), el('div', { class: 'petit' }, `${heure(p.debut)} – ${fin(p)}${p.regime ? ' · ' + p.regime : ''}`)),
          p.tel ? el('a', { class: 'tel', href: telLien(p.tel) }, p.tel) : null,
        ),
      ),
    ]) : [el('div', { class: 'vide' }, 'Personne de convoqué.')]),
  )
  const blocs = []
  for (const l of d.lieux) {
    blocs.push(el('div', { class: 'groupe' }, l.nom), el('div', { class: 'petit', style: 'margin:0 4px 4px' }, l.adresse || ''))
    for (const c of l.contacts) blocs.push(contact(c.nom, c.fonction, c.tel))
  }
  if (d.production.length) {
    blocs.push(el('div', { class: 'groupe' }, 'Production'))
    for (const c of d.production) blocs.push(contact(c.nom, c.fonction, c.tel))
  }
  if (d.compagnies.length) {
    blocs.push(el('div', { class: 'groupe' }, 'Compagnies'))
    for (const c of d.compagnies) blocs.push(contact(c.referent ? `${c.nom} — ${c.referent}` : c.nom, c.role, c.tel))
  }
  $('#contacts').replaceChildren(...(blocs.length ? blocs : [el('div', { class: 'vide' }, 'Aucun contact.')]))
  $('#regie').textContent = d.regie?.nom ? `Régie générale : ${d.regie.nom}${d.regie.tel ? ' · ' + d.regie.tel : ''}` : ''
}
const contact = (nom, fonction, tel) =>
  el('div', { class: 'ligne personne' },
    el('div', { class: 'corps' }, el('b', {}, nom), ' ', el('span', { class: 'petit' }, fonction || '')),
    tel ? el('a', { class: 'tel', href: telLien(tel) }, tel) : null,
  )

// ---------- Dispos : mes occupations, bilan intermittence, options ----------
const isoJour = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const plusJours = (iso, n) => {
  const d = new Date(iso + 'T12:00')
  d.setDate(d.getDate() + n)
  return isoJour(d)
}
const fmtJour = (iso, opts = { weekday: 'long', day: 'numeric', month: 'long' }) => {
  const s = new Date(iso + 'T12:00').toLocaleDateString('fr-FR', opts)
  return s[0].toUpperCase() + s.slice(1)
}
const GENRES = {
  convocation: { label: 'Convoqué', couleur: '#b8452f', dur: true },
  projet: { label: 'Projet', couleur: '#b8452f', dur: true },
  contrat: { label: 'Contrat', couleur: '#b8452f', dur: true },
  option: { label: 'Option', couleur: '#b7791f' },
  locale: { label: 'Option (iPhone)', couleur: '#b7791f' },
  rdv: { label: 'Rendez-vous', couleur: '#1f5fa8' },
  perso: { label: 'Perso', couleur: '#546e7a' },
}
let moisAffiche = isoJour().slice(0, 7)
let jourChoisi = isoJour()

function chargerDispos(d) {
  // Les options déjà envoyées au Mac et revenues dans le fichier (pistes) ne sont plus gardées ici
  const revenues = new Set((d.items || []).map((x) => x.oppId).filter(Boolean))
  etat.options = etat.options.filter((o) => !(o.exporte && revenues.has(o.id)))
  etat.dispos = d
  etat.disposOuvert = true
  sauver()
  fermerMenu()
  vue = 'dispos'
  toast(`Dispos chargées : ${d.items.length} occupation(s) sur 13 mois`)
  afficher()
}

function occupations() {
  const l = (etat.dispos?.items || []).map((x) => ({ ...x }))
  for (const o of etat.options) l.push({ genre: 'locale', debut: o.debut, fin: o.fin || o.debut, titre: o.libelle || o.organisme || 'Option', detail: [o.organisme, o.contact, o.tel].filter(Boolean).join(' · '), option: o })
  return l
}
const duJour = (l, j) => l.filter((x) => x.debut <= j && (x.fin || x.debut) >= j)
const ordre = (x) => (GENRES[x.genre]?.dur ? 0 : x.genre === 'option' || x.genre === 'locale' ? 1 : 2)

function afficherDispos() {
  const l = occupations()
  const auj = isoJour()
  // Bilan intermittence
  const it = etat.dispos?.intermittence
  const carte = $('#dispo-inter')
  carte.hidden = !it
  if (it) {
    const manque = Math.max(0, it.seuil - it.total)
    const pct = (h) => Math.min(100, (h / it.seuil) * 100)
    const jours = it.dateAnniversaire ? Math.round((new Date(it.dateAnniversaire + 'T12:00') - new Date(auj + 'T12:00')) / 86400000) : null
    carte.className = 'carte inter' + (manque ? '' : ' ok')
    carte.replaceChildren(...[
      el('div', { class: 'etiquette' }, 'Intermittence'),
      el('div', { class: 'chiffres' }, el('b', {}, fmtH(it.total)), el('span', { class: 'petit' }, `/ ${it.seuil} h`), manque ? null : el('span', { class: 'petit' }, ' ✓ seuil atteint')),
      el('div', { class: 'jauge' }, el('div', { class: 'acquis', style: `width:${pct(it.acquis)}%` }), el('div', { class: 'prevu', style: `width:${Math.max(0, pct(it.total) - pct(it.acquis))}%` })),
      el('div', { class: 'petit' }, `${fmtH(it.acquis)} acquises${it.prevu ? ` · ${fmtH(it.prevu)} prévues` : ''}`),
      manque ? el('div', { class: 'petit' }, el('b', {}, `Il manque ${fmtH(manque)}`), it.dateAnniversaire ? ` avant le ${fmtJour(it.dateAnniversaire, { day: 'numeric', month: 'long', year: 'numeric' })}${jours !== null ? ` (dans ${jours} j)` : ''}` : ' sur les 12 derniers mois') : null,
    ].filter(Boolean))
  }
  // Calendrier du mois
  const [a, m] = moisAffiche.split('-').map(Number)
  const premier = `${moisAffiche}-01`
  const nbJours = new Date(a, m, 0).getDate()
  const decalage = (new Date(premier + 'T12:00').getDay() + 6) % 7
  $('#mois-titre').textContent = new Date(premier + 'T12:00').toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
  const cels = []
  for (let i = 0; i < decalage; i++) cels.push(el('span', { class: 'jour-cel hors' }))
  for (let n = 1; n <= nbJours; n++) {
    const j = `${moisAffiche}-${pad(n)}`
    const x = duJour(l, j)
    const cls = ['jour-cel']
    if (j < auj) cls.push('passe')
    if (j === auj) cls.push('aujourdhui')
    if (j === jourChoisi) cls.push('choisi')
    if (x.some((y) => GENRES[y.genre]?.dur)) cls.push('occupe')
    if (x.some((y) => y.genre === 'option' || y.genre === 'locale')) cls.push('option')
    const rdv = x.some((y) => y.genre === 'rdv' || y.genre === 'perso')
    cels.push(el('button', { type: 'button', class: cls.join(' '), 'aria-label': fmtJour(j), onclick: () => { jourChoisi = j; afficherDispos() } }, String(n), rdv ? el('span', { class: 'point' }) : null))
  }
  $('#grille').replaceChildren(...cels)
  // Détail du jour choisi
  $('#jour-titre').textContent = fmtJour(jourChoisi)
  const x = duJour(l, jourChoisi).sort((p, q) => ordre(p) - ordre(q))
  $('#jour-detail').replaceChildren(...(x.length ? x.map(ligneOccupation) : [el('div', { class: 'carte libre' }, '✓ Libre')]))
  // Options saisies ici
  const aEnvoyer = etat.options.filter((o) => !o.exporte).length
  $('#options-etat').textContent = aEnvoyer ? `● ${aEnvoyer} à envoyer au Mac (⋯ → Sync)` : ''
  $('#options').replaceChildren(
    ...(etat.options.length
      ? [...etat.options].sort((p, q) => p.debut.localeCompare(q.debut)).map((o) =>
          el('div', { class: 'ligne occ', style: '--c:#b7791f' },
            el('div', { class: 'corps' },
              el('div', { class: 'genre' }, o.exporte ? 'Option · envoyée au Mac' : 'Option · à envoyer'),
              el('b', {}, o.libelle || o.organisme || 'Option'),
              el('div', { class: 'petit' }, periode(o.debut, o.fin) + (o.organisme && o.libelle ? ' · ' + o.organisme : '')),
              o.contact || o.tel ? el('div', { class: 'petit' }, [o.contact, o.tel].filter(Boolean).join(' · ')) : null,
            ),
            o.tel ? el('a', { class: 'tel', href: telLien(o.tel) }, '☎︎') : null,
            el('button', { type: 'button', class: 'suppr-plage', 'aria-label': "Supprimer l'option", onclick: () => supprimerOption(o) }, '✕'),
          ),
        )
      : [el('div', { class: 'petit', style: 'margin:0 4px' }, 'Aucune. « Poser une option » pendant un appel : elle partira au Mac au prochain Sync.')]),
  )
  $('#dispos-info').textContent = !etat.dispos
    ? "Pour voir vos occupations ici : sur le Mac, Bureau → Intermittence → « Mes dispos → iPhone », puis ouvrez le fichier ici (⋯ → Charger un fichier RG)."
    : etat.dispos.moiDansAnnuaire ? '' : "Vos convocations jour par jour n'apparaissent pas : sur le Mac, choisissez « Moi dans l'annuaire » (Bureau → Intermittence)."
}
const periode = (d, f) => (f && f !== d ? `du ${fmtJour(d, { day: 'numeric', month: 'short' })} au ${fmtJour(f, { day: 'numeric', month: 'short' })}` : fmtJour(d, { weekday: 'short', day: 'numeric', month: 'short' }))
function ligneOccupation(x) {
  const g = GENRES[x.genre] || GENRES.perso
  return el('div', { class: 'ligne occ', style: `--c:${g.couleur}` },
    el('div', { class: 'corps' },
      el('div', { class: 'genre' }, g.label + (x.horaires ? ' · ' + x.horaires : '')),
      el('b', {}, x.titre),
      x.detail ? el('div', { class: 'petit' }, x.detail) : null,
      x.fin && x.fin !== x.debut ? el('div', { class: 'petit' }, periode(x.debut, x.fin)) : null,
    ),
  )
}
$('#mois-prec').addEventListener('click', () => changerMois(-1))
$('#mois-suiv').addEventListener('click', () => changerMois(1))
function changerMois(n) {
  const [a, m] = moisAffiche.split('-').map(Number)
  const d = new Date(a, m - 1 + n, 1, 12)
  moisAffiche = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
  afficherDispos()
}
// Balayage gauche / droite sur le calendrier
let toucheX = null
$('#grille').addEventListener('touchstart', (e) => (toucheX = e.touches[0].clientX), { passive: true })
$('#grille').addEventListener('touchend', (e) => {
  if (toucheX === null) return
  const dx = e.changedTouches[0].clientX - toucheX
  toucheX = null
  if (Math.abs(dx) > 60) changerMois(dx < 0 ? 1 : -1)
})
$('#btn-ouvrir-dispos').addEventListener('click', () => {
  etat.disposOuvert = true
  sauver()
  vue = 'dispos'
  afficher()
})

// --- Poser une option ---
function ouvrirOption(debut) {
  $('#form-option').reset()
  $('#opt-debut').value = debut || jourChoisi
  $('#opt-fin').value = debut || jourChoisi
  majConflits()
  $('#feuille-option').hidden = false
}
function majConflits() {
  const d = $('#opt-debut').value
  let f = $('#opt-fin').value
  const zone = $('#opt-conflits')
  if (!d) return zone.replaceChildren()
  if (!f || f < d) f = d
  const x = occupations().filter((y) => y.debut <= f && (y.fin || y.debut) >= d)
  const vus = new Set()
  const uniques = x.filter((y) => { const k = y.genre + y.titre; if (vus.has(k)) return false; vus.add(k); return true }).sort((p, q) => ordre(p) - ordre(q))
  zone.replaceChildren(
    ...(uniques.length
      ? uniques.map((y) => el('div', { class: 'conflit' + (GENRES[y.genre]?.dur ? ' dur' : '') }, `${GENRES[y.genre]?.dur ? '⛔' : '⚠'} ${GENRES[y.genre]?.label || ''} : ${y.titre}${y.debut === y.fin || !y.fin ? ' (' + fmtJour(y.debut, { day: 'numeric', month: 'short' }) + ')' : ' (' + periode(y.debut, y.fin) + ')'}`))
      : [el('div', { class: 'dispo-ok' }, etat.dispos ? '✓ Libre sur cette période' : 'Aucune occupation connue (dispos non chargées)')]),
  )
}
$('#opt-debut').addEventListener('change', () => {
  if (!$('#opt-fin').value || $('#opt-fin').value < $('#opt-debut').value) $('#opt-fin').value = $('#opt-debut').value
  majConflits()
})
$('#opt-fin').addEventListener('change', majConflits)
$('#btn-option').addEventListener('click', () => ouvrirOption())
$('#btn-option-jour').addEventListener('click', () => ouvrirOption(jourChoisi))
$('#btn-annuler-option').addEventListener('click', () => ($('#feuille-option').hidden = true))
$('#feuille-option').addEventListener('click', (ev) => ev.target.id === 'feuille-option' && ($('#feuille-option').hidden = true))
$('#form-option').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const debut = $('#opt-debut').value
  let finO = $('#opt-fin').value
  if (!debut) return toast('Indiquez la date.')
  if (!finO || finO < debut) finO = debut
  const v = (id) => $(id).value.trim()
  if (!v('#opt-organisme') && !v('#opt-libelle')) return toast("Indiquez l'employeur ou l'objet de l'option.")
  etat.options.push({ id: nouvelId('opp'), debut, fin: finO, organisme: v('#opt-organisme'), libelle: v('#opt-libelle'), contact: v('#opt-contact'), tel: v('#opt-tel'), notes: v('#opt-notes'), cree: new Date().toISOString(), exporte: false })
  etat.disposOuvert = true
  sauver()
  $('#feuille-option').hidden = true
  jourChoisi = debut
  moisAffiche = debut.slice(0, 7)
  afficher()
  toast('Option enregistrée : envoyez-la au Mac (⋯ → Sync)')
})
function supprimerOption(o) {
  if (!confirm(o.exporte ? 'Retirer cette option de l’iPhone ? (Déjà envoyée : elle reste dans RG sur le Mac.)' : 'Supprimer cette option ?')) return
  etat.options = etat.options.filter((x) => x.id !== o.id)
  sauver()
  afficher()
}

// ---------- Fermer la journée chargée ----------
function fermerJournee() {
  if (!etat.donnees) return
  const nonEnvoyes = etat.messages.filter((m) => m.origine === 'iphone' && !m.exporte).length
  const avert = [nonEnvoyes ? `${nonEnvoyes} message(s)` : '', etat.pointageAEnvoyer ? 'des heures pointées' : ''].filter(Boolean).join(' et ')
  if (avert && !confirm(`${avert} pas encore envoyé(s) au Mac seront perdus. Fermer quand même ? (Sinon : ⋯ → Sync d'abord.)`)) return
  Object.assign(etat, { donnees: null, messages: [], plages: [], supprimees: [], pointageAEnvoyer: false, disposOuvert: true })
  sauver()
  fermerMenu()
  vue = 'dispos'
  afficher()
  toast('Journée fermée')
}
document.querySelectorAll('[data-fermer-journee]').forEach((b) => b.addEventListener('click', fermerJournee))

// ---------- Menu ----------
const fermerMenu = () => ($('#menu').hidden = true)
$('#btn-menu').addEventListener('click', () => {
  $('#btn-sync').disabled = !etat.donnees && !etat.options.length
  $('#btn-fermer-journee-menu').hidden = !etat.donnees
  $('#menu').hidden = false
})
$('#btn-fermer-menu').addEventListener('click', fermerMenu)
$('#menu').addEventListener('click', (ev) => ev.target.id === 'menu' && fermerMenu())
$('#btn-sync').addEventListener('click', () => {
  fermerMenu()
  synchroniser()
})

// ---------- Horloge et hors connexion ----------
afficher()
setInterval(() => {
  if (!etat.donnees) return
  afficherMaintenant()
  if (vue === 'contacts') afficherContacts()
}, 15000)
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && etat.donnees && afficherMaintenant())
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {})

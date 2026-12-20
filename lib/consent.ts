export const PURPOSE_KEYS = [
  "photos_internal_app",
  "photos_website_social",
  "photos_print",
  "share_contacts_with_parents",
  "outings_local",
  "outings_transport",
  "sunscreen",
  "external_specialists"
] as const
export type PurposeKey = typeof PURPOSE_KEYS[number]
export const PURPOSE_LABELS: Record<PurposeKey, string> = {
  "photos_internal_app": "In-app photos",
  "photos_website_social": "Website & social",
  "photos_print": "Printed photos",
  "share_contacts_with_parents": "Parent contacts",
  "outings_local": "Local outings",
  "outings_transport": "Transport",
  "sunscreen": "Sunscreen",
  "external_specialists": "Specialists"
}
export const LANGUAGES = { en: "English", de: "Deutsch", fr: "Français", it: "Italiano", al: "Shqip" }
export type ConsentLanguage = keyof typeof LANGUAGES
export type Purpose = { key: PurposeKey; version: number; text: Record<ConsentLanguage, string> }
export type ConsentStatus = "granted" | "denied" | "withdrawn"
export type Decision = { purpose_key: PurposeKey; purpose_version: number; status: ConsentStatus }
export type Choices = Partial<Record<PurposeKey, ConsentStatus>>
export type ConsentState = ConsentStatus | "missing" | "outdated"
export type ConsentMatrix = {
  purposes: Purpose[]
  kids: { id: string; name: string; states: Record<PurposeKey, ConsentState> }[]
}

export const DEFAULT_PURPOSES: Purpose[] = [
  {
    "key": "photos_internal_app",
    "version": 1,
    "text": {
      "en": "Share photos of my child in the private class app.",
      "de": "Fotos meines Kindes in der geschlossenen Gruppen-App teilen.",
      "fr": "Partager des photos de mon enfant dans l’application privée du groupe.",
      "it": "Condividere foto di mio figlio nell’app privata del gruppo.",
      "al": "Ndani fotografi të fëmijës tim në aplikacionin privat të grupit."
    }
  },
  {
    "key": "photos_website_social",
    "version": 1,
    "text": {
      "en": "Publish photos of my child on the centre’s website and social media.",
      "de": "Fotos meines Kindes auf der Website und in den sozialen Medien der Kita veröffentlichen.",
      "fr": "Publier des photos de mon enfant sur le site et les réseaux sociaux de la crèche.",
      "it": "Pubblicare foto di mio figlio sul sito e sui social media del nido.",
      "al": "Publikoni fotografi të fëmijës tim në faqen e çerdhes dhe në rrjetet sociale."
    }
  },
  {
    "key": "photos_print",
    "version": 1,
    "text": {
      "en": "Use photos of my child in printed materials from the centre.",
      "de": "Fotos meines Kindes in Drucksachen der Kita verwenden.",
      "fr": "Utiliser des photos de mon enfant dans les publications imprimées de la crèche.",
      "it": "Usare foto di mio figlio nei materiali stampati del nido.",
      "al": "Përdorni fotografi të fëmijës tim në materialet e shtypura të çerdhes."
    }
  },
  {
    "key": "share_contacts_with_parents",
    "version": 1,
    "text": {
      "en": "Share my name, email and phone number with other parents in my child’s class.",
      "de": "Meinen Namen, meine E-Mail-Adresse und Telefonnummer mit anderen Eltern der Gruppe teilen.",
      "fr": "Partager mon nom, mon adresse e-mail et mon numéro de téléphone avec les autres parents du groupe.",
      "it": "Condividere il mio nome, la mia e-mail e il mio numero di telefono con gli altri genitori del gruppo.",
      "al": "Ndani emrin, emailin dhe numrin tim të telefonit me prindërit e tjerë të grupit."
    }
  },
  {
    "key": "outings_local",
    "version": 1,
    "text": {
      "en": "Allow my child to join supervised local outings on foot.",
      "de": "Mein Kind darf an begleiteten Ausflügen zu Fuss in der Umgebung teilnehmen.",
      "fr": "Autoriser mon enfant à participer aux sorties locales accompagnées à pied.",
      "it": "Autorizzare mio figlio a partecipare alle uscite a piedi accompagnate nei dintorni.",
      "al": "Lejoni fëmijën tim të marrë pjesë në shëtitje lokale në këmbë me shoqërues."
    }
  },
  {
    "key": "outings_transport",
    "version": 1,
    "text": {
      "en": "Allow my child to join supervised outings using transport.",
      "de": "Mein Kind darf an begleiteten Ausflügen mit Verkehrsmitteln teilnehmen.",
      "fr": "Autoriser mon enfant à participer aux sorties accompagnées avec transport.",
      "it": "Autorizzare mio figlio a partecipare alle uscite accompagnate con mezzi di trasporto.",
      "al": "Lejoni fëmijën tim të marrë pjesë në ekskursione të mbikëqyrura me transport."
    }
  },
  {
    "key": "sunscreen",
    "version": 1,
    "text": {
      "en": "Allow staff to apply sunscreen to my child.",
      "de": "Das Personal darf mein Kind mit Sonnencreme eincremen.",
      "fr": "Autoriser le personnel à appliquer de la crème solaire à mon enfant.",
      "it": "Autorizzare il personale ad applicare la crema solare a mio figlio.",
      "al": "Lejoni stafin t’i vendosë fëmijës tim krem mbrojtës nga dielli."
    }
  },
  {
    "key": "external_specialists",
    "version": 1,
    "text": {
      "en": "Allow external specialists to work with my child at the centre.",
      "de": "Externe Fachpersonen dürfen in der Kita mit meinem Kind arbeiten.",
      "fr": "Autoriser des spécialistes externes à travailler avec mon enfant à la crèche.",
      "it": "Autorizzare specialisti esterni a lavorare con mio figlio presso il nido.",
      "al": "Lejoni specialistët e jashtëm të punojnë me fëmijën tim në çerdhe."
    }
  }
]

export function currentPurposes(catalog: Purpose[]): Purpose[] {
  const latest = new Map<PurposeKey, Purpose>()
  for (const p of catalog) {
    if (p.version > (latest.get(p.key)?.version ?? 0)) latest.set(p.key, p)
  }
  return [...latest.values()]
}

export function decisionsFor(purposes: Purpose[], choices: Choices): Decision[] {
  return purposes.flatMap(({ key, version }) => {
    const status = choices[key]
    return status ? [{ purpose_key: key, purpose_version: version, status }] : []
  })
}

export function consentState(purpose: Purpose, latest?: Decision): ConsentState {
  if (!latest || latest.purpose_key !== purpose.key) return "missing"
  return latest.purpose_version === purpose.version ? latest.status : "outdated"
}

export function consentChecks(matrix: ConsentMatrix) {
  const states = new Map(matrix.kids.map(k => [k.id, k.states]))
  function hasConsent(kidId: string, purpose: PurposeKey) {
    return states.get(kidId)?.[purpose] === "granted"
  }
  function missing(purpose: PurposeKey) {
    return matrix.kids.filter(k => !hasConsent(k.id, purpose)).map(k => k.name)
  }
  return { hasConsent, missing }
}

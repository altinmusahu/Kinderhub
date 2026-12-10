// Short user-facing error strings for responses we generate ourselves (not the model).
// The dashboard UI is English, but users ask in many languages, so the few server messages
// are localized from Accept-Language / the locale cookie.

type Lang = "en" | "sq" | "sr" | "mk" | "de"
type Key = "quota" | "rateLimit" | "refusal" | "generic"

const STRINGS: Record<Lang, Record<Key, string>> = {
  en: {
    quota: "Your kindergarten has used all AI assistant questions for this month. The limit resets on the 1st. An Owner can upgrade the plan for a higher limit.",
    rateLimit: "You're sending questions very quickly. Please wait a minute and try again.",
    refusal: "Sorry, I can't help with that. I can only answer questions about using Kinderhub.",
    generic: "Something went wrong while answering. Please try again.",
  },
  sq: {
    quota: "Kopshti juaj ka përdorur të gjitha pyetjet e asistentit AI për këtë muaj. Kufiri rifillon më 1 të muajit. Pronari mund ta përmirësojë planin për një kufi më të lartë.",
    rateLimit: "Po dërgoni pyetje shumë shpejt. Ju lutem prisni një minutë dhe provoni përsëri.",
    refusal: "Më vjen keq, nuk mund të ndihmoj me këtë. Mund të përgjigjem vetëm për përdorimin e Kinderhub.",
    generic: "Diçka shkoi keq gjatë përgjigjes. Ju lutem provoni përsëri.",
  },
  sr: {
    quota: "Vaš vrtić je iskoristio sva pitanja AI asistentu za ovaj mesec. Limit se resetuje 1. u mesecu. Vlasnik može nadograditi plan za veći limit.",
    rateLimit: "Šaljete pitanja prebrzo. Sačekajte minut i pokušajte ponovo.",
    refusal: "Izvinite, ne mogu da pomognem sa tim. Mogu da odgovaram samo na pitanja o korišćenju Kinderhub-a.",
    generic: "Došlo je do greške. Pokušajte ponovo.",
  },
  mk: {
    quota: "Вашата градинка ги искористи сите прашања до AI асистентот за овој месец. Лимитот се ресетира на 1-ви. Сопственикот може да го надгради планот за поголем лимит.",
    rateLimit: "Испраќате прашања многу брзо. Почекајте една минута и обидете се повторно.",
    refusal: "Извинете, не можам да помогнам со тоа. Одговарам само на прашања за користење на Kinderhub.",
    generic: "Нешто тргна наопаку. Обидете се повторно.",
  },
  de: {
    quota: "Ihre Kita hat alle Fragen an den KI-Assistenten für diesen Monat verbraucht. Das Limit wird am 1. zurückgesetzt. Der Inhaber kann den Tarif für ein höheres Limit upgraden.",
    rateLimit: "Sie senden sehr schnell Fragen. Bitte warten Sie eine Minute und versuchen Sie es erneut.",
    refusal: "Entschuldigung, dabei kann ich nicht helfen. Ich beantworte nur Fragen zur Nutzung von Kinderhub.",
    generic: "Beim Antworten ist ein Fehler aufgetreten. Bitte versuchen Sie es erneut.",
  },
}

export function pickLang(acceptLanguage: string | null, localeCookie: string | undefined): Lang {
  if (localeCookie === "al") return "sq"
  for (const part of (acceptLanguage ?? "").split(",")) {
    const code = part.trim().slice(0, 2).toLowerCase()
    if (code === "sq" || code === "sr" || code === "mk" || code === "de" || code === "en") return code
    if (code === "bs" || code === "hr") return "sr"
  }
  return "en"
}

export function t(lang: Lang, key: Key): string {
  return STRINGS[lang][key]
}

export type { Lang as AssistantLang }

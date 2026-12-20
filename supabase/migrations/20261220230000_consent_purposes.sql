-- Keep every revision of a purpose. Seed both existing and future tenants.
create or replace function public.initial_consent_purposes() returns jsonb
language sql immutable as $$
  select $seed$[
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
]$seed$::jsonb;
$$;

create or replace function public.seed_tenant_consents() returns trigger
language plpgsql as $$
begin
  insert into public.tenant_settings (tenant_id, key, value)
  values (new.id, 'consent.purposes', public.initial_consent_purposes())
  on conflict (tenant_id, key) do nothing;
  return new;
end;
$$;

create or replace trigger seed_tenant_consents after insert on public.tenants
for each row execute function public.seed_tenant_consents();

insert into public.tenant_settings (tenant_id, key, value)
select id, 'consent.purposes', public.initial_consent_purposes() from public.tenants
on conflict (tenant_id, key) do nothing;

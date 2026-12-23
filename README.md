# Ringeliste

Upload en leadliste (CSV) og ring leads op med ét klik. Opkaldene går som standard gennem brugerens
egen telefon og dens SIM-kort, så de koster det samme som alle andre opkald på abonnementet.

## Start lokalt

```bash
npm install
npm run dev
```

Åbn http://localhost:3000. Der ligger en testfil i `eksempel/leads-eksempel.csv`.

## Opkald gennem din egen telefon (standard)

Uden SIP-opsætning ringer appen gennem brugerens telefon. Under **Ring via** i toppen vælges hvordan:

- **Denne enhed:** "Ring op" er et almindeligt telefonlink (`tel:`). Åbnes appen på telefonen, ringer
  telefonen selv op. På en Mac med iPhone (samme Apple-konto og Wi-Fi, "Opkald på andre enheder" slået
  til) går opkaldet gennem iPhonen med lyden på Mac'en. På Windows kan Phone Link tage imod linket.
- **Min telefon:** computeren sender nummeret til brugerens telefon, som har `/telefon` åben og er logget
  ind som samme bruger. Telefonen ringer op, og man taler i telefonen eller dens headset. Virker med
  enhver computer.

Begrænsninger, som følger af telefonerne og ikke kan kodes væk: telefonen (eller Mac'en) beder om en
bekræftelse pr. opkald, appen kan ikke lægge på, optage eller se, om der blev svaret, og varigheden er
et skøn. På en telefon måles tiden, hvor opkaldsskærmen dækker siden (ringetid medregnet); på en
computer måles fra klikket, til man trykker Afslut eller vælger udfald. Udfaldene "Intet svar" og
"Optaget" gemmes med 0 sekunder. Opkald gemmes med `call_sid` `tel` (Denne enhed) eller `tel-fjern`
(Min telefon).

"Min telefon" bruger tabellen `phone_links` (én række pr. bruger) og `/api/phone`. Telefonsiden spørger
serveren hvert 2,5. sekund, mens computeren er aktiv, og går på pause efter 10 minutter uden.

## Login og brugere

`APP_USER` (standard: `admin`) og `APP_PASSWORD` er administratorens login. Administratoren kan
under "Brugere" i toppen af appen oprette og slette brugere og give dem ny adgangskode.
Hver bruger har sit eget login og ser kun de lister, vedkommende selv har uploadet; det gælder også
administratoren. Slettes en bruger, slettes brugerens lister og leads med. Adgangskoder gemmes kun
som scrypt-hash. Uden `APP_PASSWORD` er appen kun åben under lokal udvikling og spærret i produktion.

## Valgfrit: opkald i browseren fra egne numre (SIP/WebRTC)

Er `SIP_ACCOUNTS` udfyldt, ringer appen i stedet direkte fra browseren med en SIP-klient (JsSIP). Lyden
går gennem computerens mikrofon og højttaler/headset. Hvert nummer sættes op som en konto i
`SIP_ACCOUNTS` i `.env.local` (se felterne i `.env.example`), og du vælger i toppen af appen, hvilket
nummer du ringer fra. En bruger uden egen SIP-konto ringer fortsat gennem sin telefon.

**Eget nummer pr. bruger:** sæt `"owner":"brugernavn"` på en konto, så er det kun den bruger, der
ser og ringer fra nummeret (administratoren hedder som `APP_USER`, normalt `admin`). Konti uden
`owner` deles af alle brugere.

Fra din udbyder skal du bruge: SIP-brugernavn, adgangskode, SIP-domæne og en **WebSocket-adresse (WSS)**.

- **Udbyderen understøtter WebRTC / SIP over WebSocket:** udfyld `SIP_ACCOUNTS`, så er du i gang.
- **Udbyderen har kun almindelig SIP (UDP/TCP):** så skal der en lille telefoncentral imellem
  (f.eks. Asterisk eller FreeSWITCH), som taler WebSocket med browseren og almindelig SIP med
  udbyderen. `wsUrl` og `domain` peger da på din egen central i stedet.

Viser appen "Ingen forbindelse", er det typisk forkert `wsUrl`, forkert login, eller at udbyderen
ikke tilbyder WebSocket. Afviser udbyderen nummeret, så prøv et andet `dialFormat`.

Bemærk: browseren skal kunne logge på udbyderen, så SIP-adgangskoderne sendes til den indloggede
browser. Brug derfor altid login og HTTPS, når appen ligger på nettet (mikrofonen virker i øvrigt
kun på HTTPS eller localhost). Indgående opkald håndteres ikke endnu.

## Data og hosting

Leads, noter og opkaldshistorik gemmes i Postgres (`DATABASE_URL`). Appen ligger på Vercel som
projektet `ringeliste` med domænet `ring.tilkoblet.dk`. Miljøvariabler (`APP_USER`, `APP_PASSWORD`,
`SIP_ACCOUNTS`) sættes under projektets Settings → Environment Variables og kræver en ny udlægning
(`npx vercel deploy --prod`) for at træde i kraft. Til lokal kørsel hentes de med `npx vercel env pull`.

## Lovgivning

Uanmodede salgsopkald til private forbrugere er som hovedregel forbudt i Danmark (forbrugeraftaleloven § 4),
og Robinsonlisten skal respekteres. B2B-opkald er tilladt. Leadlister indeholder persondata og er omfattet af GDPR.

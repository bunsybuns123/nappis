# Näppis AFK 0.2.12

Chrome-lisäosa Näppistaiturin näppäinpeliin. Automaattinen tila lukee
näkyvän näppäinpyynnön, lähettää näppäimen ja siirtyy seuraavaan tehtävään.
65 minuuttia on harjoittelutavoite. Ajo jatkuu myös tavoitteen jälkeen, kunnes
pysäytät sen itse.

## Käyttö

1. Asenna `extension`-kansio Chromeen [ASENNUS.txt](ASENNUS.txt)-ohjeen mukaan.
2. Avaa Näppistaiturin kurssin oppitunti, esimerkiksi Motoriset taidot.
3. Avaa lisäosa. Jos tila on `Peli tunnistettu`, paina `Aloita`.
4. Voit sulkea lisäosan pienen ikkunan ja minimoida Chromen.
   Pidä selain ja pelin välilehti auki.

Tekstiä tai näppäinten aluetta ei tarvitse valita automaattisessa tilassa.
`Tauko` keskeyttää syötön ja ajan laskennan. `Jatka` jatkaa samaa istuntoa.
Pysäytä-painike tai `Alt + Shift + X` pysäyttää. Sulje saman välilehden DevTools
ennen käynnistystä. Chrome näyttää kirjoitusyhteyden ilmoituksen.

## Tehtävien vaihto ja yli tunnin tavoite

- Uuden oppitunnin yhteenvedossa Space valitsee keltaisella korostetun
  pallon. Harmaita tulevia harjoituksia tai tehtyjä harjoituksia ei valita.
  Valinnan jälkeen ensimmäisellä kerralla näkyvät tietoruudut jatketaan
  yksi kerrallaan Spacella. Vihreä välilyöntikehote tunnistetaan myös kuvana
  ja sen pystysijainti voi vaihdella ohjetekstin pituuden mukaan.
  Myös alakulman vihreä nuolinappi käynnistää Space-etenemisen ilman ohjetekstiä.
- Ohjeruudut, tulokset ja keskeneräisen oppitunnin yhteenveto jatketaan
  Spacella. Näkymän pitää pysyä vakaana vähintään 1,2 sekuntia. Lataaminen
  käynnistää odotuksen uudelleen; epäonnistunut painallus tarkistetaan ja uusitaan.
- Tasonvalinnassa punaiset pallot kertovat jäljellä olevat kierrokset.
  Ohjelma valitsee ensin tähdellä suositellun tason ja seuraavilla kierroksilla
  seuraavan numeron. Jokaisen kierroksen tuloksesta painetaan Space.
  Kierroksia ei ohiteta vihreällä seuraavan nuolella.
- "Mahtavaa! / Kaikki kierrokset tehty" -kortti jatketaan Spacella myös
  silloin, kun kaikki neljä palloa näkyvät edelleen punaisina. Kortin
  "Pelaa vielä yksi kierros?" -valintaa ei käytetä automaattisessa etenemisessä.
- Jos uuden kierroksen aloituskehote puuttuu, ohjelma odottaa tunnistettua
  pelinäkymää 1,2 sekuntia ja painaa Spacea kerran ennen kirjaimia.
  Lataaminen aloittaa odotuksen uudelleen. Painalluksen jälkeen odotetaan
  0,4 sekuntia ja luetaan pelin kirjain uudelleen.
  Tämä aloitus toistuu jokaisella uudella kierroksella myös samassa iframe-kehyksessä.
  Näkyvästä aloituskehotteesta jo lähetetty Space korvaa varapainalluksen.
- Jokaisen pelin "Aseta käsi näppäimistölle ja paina välilyöntiä" -ruutu
  jatketaan Spacella ennen pelinäppäinten etsimistä. Molempien käsien
  kuvamuotoiset aloitusohjeet tunnistetaan myös ilman luettavaa tekstiä.
  Välilyöntikehotetta etsitään pelialueelta, vaikka sen paikka muuttuu
  oppitunnin tai käden mukaan. Paikan muutos ei nollaa uusintaviivettä.
  Taustan animaatio ei käynnistä latausviivettä jatkuvasti uudelleen.
  Jos ohje on yhä näkyvissä, Space uusitaan viiveellä kunnes peli alkaa.
- Kun kierroksia ei ole jäljellä, Space jatkaa harjoituksen yhteenvedosta.
  X sulkee oppitunnin vasta kaikkien harjoitusten valmistuttua.
- Valmiin oppitunnin yläreunan merkki ohjaa painamaan oikean yläkulman X:ää.
- Oppituntivalikosta valitaan pienin avoin numero ilman checkmarkkia.
  Jo suoritetut ja lukitut oppitunnit ohitetaan.
- Oppituntikortti avataan sivun todellisen Tab-järjestyksen mukaan.
  Fokus palautetaan alkuun ja Enter lähetetään vain, kun oikea tekemätön
  kortti on kohdistettu. Jos kortin näppäimistöreitti ei ole käytettävissä,
  käytetään tunnistettua kortin napsautuskohtaa.
- Käyttäjän mittaamassa järjestyksessä oppitunti 2 vaatii 9 Tabia. Yksi kortti
  on yksi Tab-kohde, joten samasta lähtökohdasta oppitunnit 3, 4, 5, 6 ja 7
  vaativat 10, 11, 12, 13 ja 14 Tabia. Ohjelma laskee määrät uudelleen,
  jos sivun painikkeet, lukitukset tai kohdistusjärjestys muuttuvat.
- Saman kurssin tehtävän- ja oppitunninvaihto säilyttää saman ajon.
- 65 minuutin tavoite ei sammuta ajoa. Kun kaikki avoimet oppitunnit ovat
  valmiita, lisäosa odottaa uusia oppitunteja ja pysyy päällä.
- Tauot, lataukset ja valikot eivät kasvata harjoittelulaskuria. Myös
  muuttumatta jäävä näppäinpyyntö lakkaa kasvattamasta harjoitteluaikaa.
- Debugger-yhteys pitää taustatyön käynnissä. Pelin aktiivisuus emuloidaan
  myös taustalla ja minimoidussa ikkunassa. Pelin kirjoitusalueen kohdistus
  palautetaan tarvittaessa. Välilehden automaattinen muistista poisto estetään.
- Automaattinen ajo estää tietokoneen ja näytön lepotilan toimettomuuden
  vuoksi. Estot ja välilehden asetukset vapautetaan pysäytyksessä.
- Jos seuraava tehtävä avautuu hitaasti, painallus tarkistetaan ja sitä
  yritetään uudelleen. Tuntemattomassa ruudussa odotetaan tunnistettua
  näppäintä tai etenemiskehotetta.

Laskuri mittaa lisäosan havaitsemaa harjoittelua. Näppistaiturin palvelimelle
kirjautuva peliaika ei ole sama tieto. Sitä ei ole vielä tarkistettu oikeassa
kirjautuneessa harjoituksessa. Palvelun oma ajanlaskenta ja toistettujen
tehtävien hyväksyminen pitää varmistaa pelin tulosnäkymästä.

## Vaakasuuntaiset radat ja ohjeruudun Space

Etusormien ratojen pelissä aktiivinen kehä voi olla lähellä yläreunaa.
Tämä pelityyppi tunnistetaan alareunan pistelaskurista: syöttöalue on
vasemmalla, oikean reunan mallinäppäimistö rajataan pois ja pisteet sekä
virheet luetaan alhaalta. Pisteen muutos kuittaa myös saman kirjaimen
toiston. Kotinäppäintä näyttävä tähti ei ole aktiivinen kehä.

Ohjeruudun tunniste lukee näkyvää ohjetta. Sen takana oleva laskuri tai
kirjainjono ei nollaa Space-viivettä. Space varmistetaan vielä kohdistuksen
jälkeen samasta oppitunnista ja ohjeruudusta. Jos painallus ei vaihda
näkymää, ohjeruudun Space uusitaan 1,5 sekunnin kuluttua.

Oppitunnin vaihdon hetkellisesti puuttuva sivurunko, iframe tai
kirjoituskenttä odotetaan saman ajon aikana. Myös sivun jo ilmoittaessa
latauksen valmiiksi lisäosa odottaa pelinäkymän rakentumista. Aloita-painiketta
ei tarvitse painaa uudelleen. Uuteen kierrokseen nollautuva virhelaskuri
ei tarkoita väärää näppäintä eikä katkaise ajoa.

## Kaksikäsikirjoitus ja tähdet

Koko kuvassa näkyvän suomalaisen näppäimistön 41 näppäinpaikkaa on mukana,
myös harmaat näppäimet. Kartassa ovat kaikki kolme kirjainriviä, Å/Ä/Ö,
välimerkit, Space, Enter, Tab, Caps Lock, molemmat Shiftit ja kuollut
treemanäppäin. Näppäimen väritys tai puuttuva kirjainmerkintä ei rajaa tunnistusta.
Tähti tunnistetaan kuvasta ja sen paikka ratkaisee painettavan näppäimen.
Esimerkkikuvan tähdet ovat R/P/S/M. Pistelaskurin koristeellinen tähti ohitetaan.

Version 0.2.9 tunnistin erottaa oranssin tähden myös punaisen näppäimen
taustasta. Aiempi värimaski yhdisti punaisen I/E-näppäimen taustan ja tähden
yhdeksi suorakulmioksi, jolloin tähteä ei tunnistettu. Tähden keltainen sävy
rajataan nyt erikseen ja muotomaski on kalibroitu samalla värirajauksella.
Toimitetun jumituskuvan ainoa pelitähti tunnistuu I:ksi. Sininen, vihreä,
violetti ja harmaa näppäintausta säilyvät tuettuina.

Kaikki näkyvät pelitähdet käsitellään yksi kerrallaan. Tähden katoaminen
tai pistelaskurin kasvu kuittaa syötteen ennen seuraavaa. Pisteiden muutos
ei vapauta koko näkyvää tähtierää uusiksi painalluksiksi.
Samaan paikkaan palaava tähti hyväksytään uudeksi kohteeksi katoamisen
tai uuden näkyvän tähtiobjektin jälkeen. Jos peli kierrättää samoja paikkoja
ja piirto-objekteja ilman havaittavaa tyhjää ruutua, painettujen paikkojen
merkinnät vapautuvat yksi kerrallaan vähintään 1,5 sekunnin odotuksen jälkeen.
Ensin käsitellään vielä painamattomat tähdet, sitten vanhin uudelleen näkyvä
paikka. Pistelaskurin puuttuminen ei lukitse jonoa ensimmäiseen tähteen.
Yhden ruudun välähdys ei heti vapauta painettua paikkaa: katoamista odotetaan
120 millisekuntia. Tauko ei kuluta kuittaus- tai uusintaodotusta.
Kohdistus palautetaan ennen uusintaa ja syöttö varmistetaan vielä juuri ennen
painallusta. Näkymän vaihto ja pysäytys keskeyttävät uusintapainallukset.

## Näppäinjono ja harvinaiset virheet

Suuri suljettu kehä erottaa aktiivisen kirjaimen jonossa olevista nuolista
ja pienemmästä kehästä. Esimerkiksi yhtä aikaa näkyvästä A/W/E/F-jonosta
painetaan vain aktiivista kirjainta. Myös saman kirjaimen toisto odottaa
pelin kuittausta; liikkuva kirjain ei yksin käynnistä uutta painallusta.

Automaattisessa tilassa lisätään yksi satunnainen väärä kirjain 1 000–1 800
oikean syötteen jälkeen. Sama vähimmäisväli koskee ensimmäistä virhettä
ja kaikkia seuraavia. Virheet eivät kohdistu Spaceen, Enteriin, numeroihin,
välimerkkeihin tai valikoihin. Oma virhe sallii virhelaskuriin yhden lisäyksen.
Sen jälkeen peli luetaan uudelleen: sama kirjain korjataan tai jatketaan
uuteen kirjaimeen. Muut tunnistusvirheet ilmoitetaan edelleen.
Tähtipelissä toinen tähdellä merkitty kirjain ei kelpaa satunnaiseksi virheeksi.

## Ulkoasu

Istunnon tila ja ajon painikkeet näkyvät heti ikkunan alussa. Nopeus ja käsin syötetyn tekstin asetukset löytyvät niiden alta.

## Toteutus ja varmistuksen rajat

Toimittamasi iframe-HTML vahvistaa `#canvasNav`-piirtoalueen ja
`#keysTaker`-näppäinvastaanottimen. Latauskoodi vahvistaa CreateJS-moottorin.
Emosivun Vue-koodista löytyivät oppituntikortit, lukitusmerkinnät ja reitit
`/applet/:course_key/:lesson_key` sekä `/studying`.

Tunnistin lukee pelin näkyvää CreateJS-piirtopuuta. Kuvaan perustuvassa
Motoriset taidot -profiilissa suuri aktiivisen näppäimen kehä erotetaan
pienemmästä jonossa olevasta näppäimestä. Alareunan näppäimistö ja oikean
reunan numerolaskurit rajataan pois. Yksiselitteisesti nimetyt aktiiviset
näppäimet ja seuraavan tehtävän kuvakepainikkeet tuetaan myös.

Käyttäjä on vahvistanut aiemman version toimivan oikeassa pelissä.
Version 0.2.11 korjaa alarivin oppitunnin siirtyneen kädenasetusohjeen.
Vanhan version puuttuva Space toistettiin kuvasta
image(20261009-124304).png. Korjattu versio tunnistaa tekstin myös sen
liikkuessa vaaka- tai pystysuunnassa. Valmiit valikot, tähdet ja pelikirjaimet
tarkistettiin aiemmista kuvista, eikä niiden tunnistus muuttunut.
Version 0.2.10 oikean käden aloitusohjeen puuttuva tunnistus toistettiin
kuvasta image(20261009-122246).png. Korjattu tunnistin valitsee Spacen
sekä piirtopuulla että ilman sitä. Lyhyet testit varmistavat saman ajon
jatkumisen puuttuvan sivurungon yli, viidesti ohitetun Spacen jälkeen,
sekä vaihtuvan piirtoyhteyden ja virhelaskurin nollauksen läpi.
Version 0.2.9 punaisen näppäimen tunnistusvirhe toistettiin käyttäjän uudesta
kuvasta: vanha tunnistin palautti tyhjän tähtijonon. Korjattu tunnistin löysi
I:n samoista kuvapikseleistä myös ilman CreateJS-piirtopuuta. Punainen I/E/I
testattiin tunnistimen ja syöttömoottorin yhteisessä lyhyessä testissä.
Muut näppäinvärit sekä version 0.2.8 tähtipaikkojen uusinnan korjaus
tarkistettiin myös. Tässä
päivityksessä ei tehty uusia tunnin kokeita. Minimoitua Chrome-ikkunaa ei
kokeiltu oikeassa selaimessa tässä ympäristössä.

Pelkkinä bittikarttoina piirrettyjä kirjaimia ei lueta. Kirjainpelissä kirjain
tarvitaan CreateJS-piirtopuusta. Tähtipeli käyttää kuvasta tunnistettua
näppäinpaikkaa eikä tarvitse luettavia kirjaimia. Motoriset taidot -profiilissa suljettu valkoinen
kehä voidaan tunnistaa canvas-kuvasta luettavan kirjaimen ympäriltä.
Kuvapohjainen tunnistus tukee myös ohje-, tulos-, tasonvalinta- ja
oppituntinäkymiä.

Odottamaton väärän näppäimen ilmoitus, yhteyden katkeaminen tai valitun kurssin
ulkopuolelle siirtyminen ilmoitetaan virheenä. Suljettu selain, suljettu
välilehti tai käyttöjärjestelmän sammutus katkaisee ajon.
`Asetukset > Tallenna tarkistus` tuottaa rakennetietoa jatkotutkimusta varten.

## Paikallinen testipeli

`demo/game.html` testaa automaattista näppäintunnistusta, kolmen tehtävän
ketjua ja niiden toistoa. Se on oma testipeli, joka ei kirjaa Näppistaiturin
aikaa. Sallitulla paikallisella tiedostosivulla on otettava käyttöön
lisäosan `Allow access to file URLs` -asetus.

Kehittäjä voi käyttää myös paikallista palvelinta:

```sh
python -m http.server 8765
```

Avaa `http://localhost:8765/demo/game.html`. Avaa Näppis AFK ja paina
`Aloita`. Oikeassa Chromessa näppäinten tulee kasvattaa testipelin
`selaimen näppäintä` -lukua. Virheiden pitää pysyä nollassa ja tehtävien
vaihtua automaattisesti. `window.demoGameResult()` näyttää laskurit konsolissa.

Vanha tekstiharjoitus on `demo/index.html`. Siinä automaattinen seuraava
tehtävä otetaan käyttöön erikseen. Käsin syötettävän tekstin käyttö on
lisäosan asetuksissa.

## Koodin tiedostot

| Tiedosto | Tehtävä |
| --- | --- |
| `extension/lib/game-reader.js` | Näppäinpyynnön, painikkeiden ja saman kurssin valikon lukeminen |
| `extension/lib/auto-runner.js` | Näppäimet, jatkuva eteneminen ja harjoittelutavoite |
| `extension/background.js` | Chrome-yhteys, kohdistus, navigointi ja lepotilan esto |
| `extension/lib/runner.js` | Käsin syötetyn tekstin peruttava kirjoitusmoottori |
| `extension/lib/keys.js` | Suomalaiset näppäinkoodit |
| `extension/lib/policy.js` | Sivujen ja automaattisen ajon kurssirajaus |
| `extension/content.js` | Käsin tehtävät valinnat ja rakennetarkistus |
| `extension/popup.*` | Tila, harjoitteluaika, nopeus ja ohjaimet |
| `demo/` | Paikalliset peli- ja tekstiharjoitukset |
| `tests/` | Moottorien, tunnistimen, taustan ja käyttöliittymän tarkistukset |

Oikeudet ovat `activeTab`, `scripting`, `storage`, `debugger` ja `power`.
Lisäosa käyttää Näppistaiturin HTTPS-sivua vain avatulla välilehdellä.
Automaattinen navigointi pysyy aloituskurssissa. Kirjautumissivulle,
toiseen kurssiin tai toiseen domainiin siirtyminen pysäyttää ajon.
Nopeus tallennetaan selaimen asetuksiin. Teksti säilyy vain selainistunnon
muistissa. Lisäosalla ei ole ulkopuolista palvelinta.

Toimitettuja henkilökohtaisia HTML-tallenteita tai sivuston koodeja ei
sisällytetä asennuspakettiin. Ne säilyvät alkuperäisinä liitteinä.

## Kehitystarkistukset

Node.js 20.11 tai uudempi. Npm-paketteja ei tarvita.

```sh
npm test
npm run check
npm run build
```

Valinnainen tarkistus toimittamallasi CreateJS-tiedostolla:

```sh
node scripts/check-createjs.js /path/to/createjs-2015.11.26.min.js.lataus
```

Testit käyttävät Nodea ja DOM- sekä Chrome-rajapinnan testikorvikkeita.
Ne eivät todista Chromen `isTrusted`-käyttäytymistä. ZIP sisältää kaiken
lisäosan, testipelien ja automaattitestien oman lähdekoodin.

## Chrome-dokumentaatio

- [Sivukoodin suoritus ja MAIN-ympäristö](https://developer.chrome.com/docs/extensions/reference/api/scripting)
- [Debugger ja näppäintapahtumien kuljetus](https://developer.chrome.com/docs/extensions/reference/api/debugger)
- [Taustatyön elinkaari](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle)
- [Pelin aktiivisuuden emulointi](https://chromedevtools.github.io/devtools-protocol/tot/Emulation/#method-setFocusEmulationEnabled)
- [Lepotilan esto](https://developer.chrome.com/docs/extensions/reference/api/power)

Chrome 118 tai uudempi vaaditaan. Aktiivinen debugger-yhteys pitää
lisäosan taustatyön käynnissä Chromen dokumentoidun elinkaaren mukaan.

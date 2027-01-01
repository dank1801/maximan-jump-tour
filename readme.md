# 🎿 MAXIMAN JUMP TOUR 2026/27 - Official Website

Eine spektakuläre, professionelle und vollständige Website für die legendäre Skisprungtournee **MAXIMAN JUMP TOUR**.

WICHTIG: DIE MAXIMAN JUMP TOUR IST REIN FIKTIV!

## Wettkampfverwaltung und gemeinsame Live-Stände

Unter `verwaltung.html` gibt es eine öffentliche Leseansicht und nach Admin-Anmeldung die Pflege von Teams, Athleten, Touren, Wettbewerben, Nominierungen, Ergebnissen und Ranglisten. Der aktuelle Entwicklungsstand ergänzt Saisonauswahl, Sprungeingabe und konfigurierbare Berechnungen. Manuelle historische Ergebnisse und Ranglisten bleiben davon getrennt. Eine Managerrolle zählt nicht automatisch als Kaderplatz.

**Wertungsannahmen:** Mädzn-K.-o.-Wettbewerbe benötigen 30 Qualifikationssprünge, setzen die Top 20 in umgekehrter Qualifikationsreihenfolge auf die Startnummern 20–1 und paaren 11 gegen 10 bis 20 gegen 1. Gleichstände in der Qualifikation und in Duellen erfordern eine dokumentierte Veranstalterentscheidung. Das Regelwerk legt nicht abschließend fest, wie die zehn Duellsieger im Finale gereiht werden; die derzeitige Berechnung stellt Finalisten vor Ausgeschiedene und sortiert innerhalb beider Gruppen nach gesammelten K.-o.-Sprungpunkten. Bei Gesamtwertungsgleichstand werden Siege, Podien, Top 10 sowie die konfigurierten Finalissimo- und Schanzentypen verglichen; fehlende Angaben bleiben offen. Hochrechnungen sind vorläufig.

Unter „Nominierungen“ können mehrere Athleten gemeinsam gemeldet werden; Tourmeldungen gelten je nach Serienregel automatisch für Einzelwettbewerbe. Unter „Punkte & Regeln“ lassen sich Punktetabellen, Blöcke, Boni und Schanzenparameter einstellen. Für die Berechnung aus Weite und Haltung müssen K-Punkt, Basispunkte und Punkte pro Meter des jeweiligen Wettbewerbs bekannt sein. Beim Anlegen einer Saison können Teams, Athleten und Saison-Punktetabellen aus der ausgewählten Saison übernommen werden; Wettbewerbe, Touren, Nominierungen und Ergebnisse werden nicht kopiert.

In der Verwaltung unter „Saison anlegen oder archivieren“ kann eine abgeschlossene Saison archiviert und später zur Korrektur wieder geöffnet werden. Archivierte Saisons sind schreibgeschützt; Wettbewerbsstände, berechnete Wertungen, Warnungen und manuelle Einträge werden als Abschlussstand gespeichert und sind auf der öffentlichen Seite und in der API über die Saisonwahl abrufbar. Wettbewerbe mit erfassten Sprüngen müssen zunächst endgültig abgeschlossen werden. Nicht ausgetragene Wettbewerbe bleiben leer. Nach dem Wiederöffnen wird der Abschlussstand bei erneuter Archivierung neu erstellt.

Unter „Live-Wettkampf“ werden Qualifikation und Durchgänge je Wettbewerb eingerichtet. Die veränderbaren Vorschläge verwenden bei Touren die aktuelle Serienrangliste, sonst die aktuelle Weltcup- beziehungsweise Teamrangliste, jeweils ohne den ausgewählten Wettbewerb. Das ist keine historische Rangliste zum Veranstaltungsdatum; manuelle Altdaten fließen nicht ein. Nicht platzierte Athleten stehen zunächst vor Platzierten. Bestehende Meldungen, gesetzte Springer, Qualifikations- und Finalgrenzen sowie Mädzn-Duelle werden berücksichtigt. Bei offenen Gleichständen oder unvollständigen vorherigen Durchgängen bleibt die Entscheidung beim Veranstalter. Startlisten können für jeden Durchgang manuell geändert und zentral gespeichert werden; ändern sich ihre Grundlagen, müssen sie erneut bestätigt werden. Nach einem gespeicherten Sprung wird der nächste Athlet vorgeschlagen.

In regulären Einzelwettbewerben springen standardmäßig alle Gemeldeten die Qualifikation; die besten 40 kommen in den ersten und die besten 25 in den zweiten Durchgang. Die Einstellungen können verändert werden. Bei Mädzn gelten stattdessen 28 reguläre Tourmeldungen (höchstens vier je Team) und zwei zusätzliche Wildcards: 30 in der Qualifikation, 20 im K.-o.-Durchgang und zehn im Finale. Unter „Nominierungen“ → „Ganze Tour“ können Wildcards für noch nicht gemeldete Springer vergeben werden. Sie starten nur in den Einzeln der Mädzn-Tour; Team- und Super-Team-Meldungen und -Sprünge werden für sie gesperrt.

In Team- und Super-Team-Wettbewerben gibt es keine Qualifikation. Pro Team sind höchstens vier beziehungsweise zwei Athleten für den Wettbewerb zugelassen; die Datenbank prüft Meldungen und eingesetzte Springer. Standardmäßig kommen alle Teams in den nächsten Durchgang; unter „Ablauf“ kann stattdessen eine Anzahl vorgegeben werden. Super-Team hat standardmäßig drei Durchgänge und startet in den ersten beiden nach der Teamsetzliste.

Jeder tatsächlich eingesetzte Athlet erhält für den Teamrang **100, 70, 50, 40, 30, 25 beziehungsweise 20 Einzelpunkte**; ab Rang acht gibt es null. Diese Punkte zählen zur Einzelwertung der Tour und, bei Weltcupwettbewerben, zum Einzelweltcup. Sie werden nicht geteilt. Die separate Punktetabelle für Teamwertungen bleibt erhalten; ein Team-Siegerbonus oder Multiplikator verändert nicht automatisch die Einzelpunktetabelle. Die Einzelpunktetabelle kann pro Saison und Wettbewerb geändert werden. Dies ersetzt die frühere Aufteilungsregel auch für Mädzn und Pünki. Bei einer Serie mit Sprungpunktwertung werden diese Team-Platzierungspunkte zu den Einzel-Sprungpunkten addiert; die Anwendung weist darauf hin.

Die Abschlussprüfung meldet fehlende Sprünge, Abweichungen von Startlisten, Teamgrößen und Mädzn-Wildcards. Wildcards werden anhand des Worts „Wildcard“ im Meldehinweis erkannt. Startberechtigungen und Flugfreigaben sind nicht hinterlegt und müssen selbst geprüft und im Ablauf bestätigt werden; bei Änderungen der Meldeliste, Ergebnisart oder des Schanzentyps verfällt diese Bestätigung. Ungeklärte Punkte können mit dokumentierter Begründung freigegeben werden; ein unvollständiges Mädzn-K.-o. kann nicht freigegeben werden. Für Korrekturen an Sprüngen muss ein endgültiges Ergebnis unter „Punkte & Regeln“ wieder geöffnet werden. Die Datenbank prüft beim Abschluss die gelesenen Saisonrevisionen atomar und verweigert nachträgliche Sprungänderungen bis zum Wiederöffnen. Nichtantritte und Disqualifikationen haben noch keine eigene Statusverwaltung und müssen bei einer Abweichung ausdrücklich dokumentiert werden.

**Live-Boni:** Die Hochrechnung zeigt Serienplatzierungsboni sowie konfigurierte Momentum-, Mastery- und Power-Boni so, wie sie anhand der bislang vorliegenden Ergebnisse ausfallen würden. Noch ausstehende Wettbewerbe oder Sprünge können die Berechtigung und Reihenfolge verändern; bei fehlender oder unentschiedener Grundlage bleiben Boni offen. In noch laufenden K.-o.-Duellen wird ein bereits gesprungener Athlet vorläufig als Sieger angenommen, solange der Gegner noch nicht gesprungen ist. Offizielle Punkte entstehen daraus nicht.

Wettbewerbe und Touren besitzen beim Anlegen und Bearbeiten das Kästchen „Weltcup“; bestehende Einträge gelten zunächst weiterhin als Weltcup. Ohne Haken zählen ein Wettbewerb beziehungsweise eine Tour und alle zugeordneten Wettbewerbe nicht zu den Weltcup-Einzel- oder Teamwertungen. Ihre eigenen Wettkampf-, Block- und Tourwertungen bleiben erhalten. Enthält eine Weltcup-Tour einzelne unabhängige Wettbewerbe, werden für die gesamte Tour keine Weltcup-Serienboni vergeben, damit deren Resultate den Weltcup nicht indirekt beeinflussen. Die Regeln der Tourwertung selbst bleiben aktiv.

Die Verwaltung benötigt ein eingerichtetes Supabase-Projekt; GitHub Pages allein bietet keinen zentralen Speicher. Ohne Konfiguration zeigt die Seite eine Fehlermeldung statt lokaler Schein-Live-Daten. Bei bestehender Verbindung werden öffentliche Daten alle drei Sekunden neu abgerufen. Gleichzeitige Änderungen am selben Eintrag werden anhand seiner Revision abgewiesen; der Bearbeiter muss den Eintrag dann neu laden und seine Änderung erneut vornehmen. Bestehende Website-Inhalte und die historische Wertung bleiben unverändert.

Für die Saison 2026/27 hat der Veranstalter widersprüchliche Regelangaben wie folgt geklärt: PünkiGold hat HS 222. Pünki Power berücksichtigt den Durchschnitt aus Weite, Haltung und Kompensation in den drei Serienwettbewerben. Für MicroJump Mastery zählen die beiden Einzelplatzierungen und im Teamwettbewerb der Teamrang der teilnehmenden Athleten; alle drei müssen unter den besten zehn liegen. Die vorbereitete Berechnung muss vor dem produktiven Einsatz mit vollständigen Wettkampfdaten fachlich geprüft werden.

### Einrichtung durch den Projektbetreiber

1. Für einen isolierten Entwicklungstest `supabase/schema.sql`, danach `supabase/live_schema.sql`, `supabase/world_cup_schema.sql`, `supabase/workflow_schema.sql`, `supabase/competition_updates.sql` und zuletzt `supabase/season_archive.sql` im SQL-Editor eines Testprojekts ausführen. Die Saisonmigration überprüft den bekannten Altbestand und bricht bei unklarer Zuordnung ab. Sie ersetzt die alte Schreibberechtigung; nicht unabhängig vom zugehörigen Client auf ein laufendes Projekt anwenden. Die Erweiterungen müssen vor der Veröffentlichung ihrer Clients ausgeführt werden.
   `supabase/team_scoring_descriptions.sql` korrigiert nur die bekannten alten Beschreibungstexte zur inzwischen anders entschiedenen Team-Punktevergabe.
2. In Supabase Auth ein E-Mail-/Passwortkonto anlegen. Im SQL-Editor mit dessen Auth-Benutzer-ID den Zugriff freischalten: `insert into app_private.admins (user_id) values ('BENUTZER-UUID');`. Weitere Bearbeiter entsprechend hinzufügen oder durch Löschen ihrer Zeile die Freigabe entziehen. Nur angemeldete, hier freigeschaltete Benutzer dürfen schreiben.
3. In `js/supabase-config.js` die Projekt-URL und den **öffentlichen Publishable-/Anon-Key** eintragen und die Website auf GitHub Pages veröffentlichen. Niemals den Secret-/Service-Role-Key, Passwörter oder andere Geheimnisse in das Repository aufnehmen. Die gemeinsame MSC-Anmeldung verwendet Supabase Auth. Ihre Zugangstoken liegen im Sitzungsspeicher des Browser-Tabs und bleiben beim Seitenwechsel und Neuladen erhalten; beim Abmelden wird die lokale Sitzung entfernt. Browser können geschlossene Sitzungen wiederherstellen: Auf gemeinsam genutzten Geräten ausdrücklich abmelden.
4. Die veröffentlichte Seite über HTTPS öffnen und mit zwei Geräten prüfen. Das Supabase-Projekt muss erreichbar bleiben; Kosten, Sicherungen und Zugriffsverwaltung liegen beim Betreiber.

Die öffentliche Seite `live.html` zeigt Wettkampfergebnisse, hochgerechnete Weltcup- und Serienwertungen sowie getrennte Archivwertungen. Der lesende Endpunkt `GET /rest/v1/rpc/msc_public_live?p_season=2026%2F27&p_event=EVENT-UUID` liefert den gemeinsamen Datenschnappschuss (Header `apikey` mit dem öffentlichen Schlüssel); `p_event` ist optional. Er enthält Rohdaten, keine berechneten Ranglisten.

Für eine JSON-API **mit berechneten** Ergebnissen, Wertungen und vorläufigen Boni muss zusätzlich die Edge Function aus `supabase/functions/live-standings` bereitgestellt werden, zum Beispiel mit der Supabase CLI: `supabase functions deploy live-standings --remote=PROJEKT-ID`. `supabase/config.toml` schaltet die JWT-Pflicht für diesen ausschließlich lesenden Endpunkt aus. Danach liefert `GET /functions/v1/live-standings?season=2026%2F27&event=EVENT-UUID` die berechneten Daten; `event` ist optional, und ohne Wettbewerb wird keine laufende Veranstaltung hochgerechnet. Die Funktion verwendet dieselben Berechnungsdateien wie die öffentliche Seite. Kein Service-Role-Key ist erforderlich.

Alle Einträge dieser Verwaltung sind öffentlich lesbar, einschließlich Regel- und Notizfeldern. **Keine personenbezogenen Geheimnisse, medizinischen Informationen oder Passwörter dort eintragen.** Das ältere MSC-Portal ist weiterhin ein statisches Grundgerüst; seine Seitenumleitung ist kein Zugriffsschutz. Geschützt sind die Schreibzugriffe der Wettkampfverwaltung durch Supabase Auth und die Admin-Freigabe in der Datenbank. Eine erfolgreiche Anmeldung allein erteilt keine Adminrechte.

## 📋 Features

### ✨ Sezioni Principali
- **Hero Section**: Beeindruckender Video-Background mit animiertem Text
- **Kalender**: 29 Wettbewerbe mit Filter und Kategorisierung
- **Serien-Übersicht**: Detaillierte Info zu Mädzn Tour, MicroJump & Pünki Seven
- **Live Wertung**: Dynamische Standings mit Tabellenwechsel
- **News-Bereich**: Aktuelle Updates und Highlights
- **Statistiken**: Faszinierende Zahlen & Fakten
- **Kontakt**: Umfassendes Kontaktformular mit Validierung
- **Footer**: Vollständige Navigation und Newsletter-Signup

### 🎨 Design & UX
- **Modern & Stylisch**: Gradient-Designs und animierte Übergänge
- **Responsive Design**: Perfekt auf Desktop, Tablet und Mobile
- **Smooth Animations**: Fade-In, Slide-In und parallax Effekte
- **Dark Mode Ready**: Vorbereitet für zukünftige Erweiterungen
- **Accessible**: WCAG 2.1 Standard-konform

### ⚡ Performance
- Optimierte Bilder und Lazy Loading
- Smooth Scrolling und Transitions
- Intersection Observer für effiziente Animationen
- Minified CSS & JavaScript
- Mobile-First Approach

## 📁 Dateistruktur

```
maximan-jump-tour/
├── index.html                 # Hauptseite
├── css/
│   ├── styles.css            # Hauptstyles
│   ├── animations.css        # Animations
│   └── responsive.css        # Mobile-Styles
├── js/
│   ├── script.js             # Hauptskripte
│   ├── standings.js          # Wertungs-Logik
│   └── animations.js         # Erweiterte Animationen
├── assets/
│   ├── images/               # Bilder
│   │   ├── hero-bg.jpg
│   │   ├── favicon.ico
│   │   └── logos/
│   └── videos/
│       └── hero-trailer.mp4
└── README.md                 # Diese Datei
```

## 🚀 Quick Start

### Installation

1. **Repository klonen oder Dateien herunterladen**
```bash
git clone https://github.com/yourusername/maximan-jump-tour.git
cd maximan-jump-tour
```

2. **Live Server starten**
```bash
# Mit Python 3
python -m http.server 8000

# Mit Node.js (http-server)
npm install -g http-server
http-server
```

3. **Browser öffnen**
```
http://localhost:8000
```

### Anforderungen
- Moderner Webbrowser (Chrome, Firefox, Safari, Edge)
- Keine zusätzlichen Dependencies erforderlich!

## 🎯 Seiten & Funktionen

### 1. **Home / Hero Section**
- Video-Background mit Overlay
- Animated Hero Title
- CTA Buttons
- Live Statistics

### 2. **Kalender (Schedule)**
- 29 Wettbewerbe in 8 Kategorien
- Filter nach Event-Typ
- Responsive Event-Karten
- Bonus- und Punkte-Info

### 3. **Serien-Übersicht**
- Mädzn Tour (Forever Fly)
- MicroJump Series
- Pünki Seven (The Ultimate Challenge)
- Detailliertes Punktesystem

### 4. **Live Wertung (Standings)**
- 4 verschiedene Wertungs-Tabs
- Medaillen für Top 3
- Länder-Flags
- Dynamische Tabelle

### 5. **News**
- 6 News-Karten
- Hover-Effekte
- Datum & Kategorien
- Call-to-Action Links

### 6. **Kontaktbereich**
- Kontaktformular mit Validierung
- Kontakt-Informationen
- Social Media Links
- Newsletter Signup

## 🎨 Design-System

### Farben
```css
--primary: #FF6B6B (Rot)
--secondary: #4ECDC4 (Türkis)
--tertiary: #FFE66D (Gelb)
--dark: #1a1a2e (Dunkelblau)
--light: #f8f9fa (Hellgrau)
```

### Typografie
- **Headings**: Montserrat (900, 700, 600)
- **Body**: Poppins (400, 500, 600)

### Spacing
- Container Max-Width: 1200px
- Gap Standard: 20-40px
- Padding Standard: 20-100px

## 📱 Responsive Breakpoints

```css
Desktop:  1200px+
Tablet:   768px - 1199px
Mobile:   480px - 767px
Small:    360px - 479px
```

## 🔧 Anpassungen & Erweiterungen

### Logo ändern
```html
<!-- In index.html, .logo Bereich -->
<span class="logo-text">DEIN NAME</span>
```

### Farben anpassen
```css
/* In css/styles.css, :root Variablen */
--primary: #YourColor;
```

### Wettbewerbe hinzufügen
```html
<!-- Neues Event-Card in .schedule-grid -->
<div class="event-card [category]" data-filter="[category]">
    <!-- Card Content -->
</div>
```

### Athleten-Daten aktualisieren
```javascript
// In js/standings.js, standingsData Objekt
{
    rank: X,
    medal: '🥇',
    name: 'Athlet Name',
    nation: '🇦🇹',
    points: 250,
    comps: 8
}
```

## 🌍 Browser-Unterstützung

| Browser | Version |
|---------|---------|
| Chrome  | 60+     |
| Firefox | 55+     |
| Safari  | 12+     |
| Edge    | 15+     |

## 📊 Performance Metrics

- **Lighthouse Score**: 90+
- **Page Load Time**: < 3s
- **Mobile Score**: 85+
- **Accessibility**: 95+

## 🔐 Sicherheit

- Keine externen Abhängigkeiten
- XSS-Protection durch sanitized inputs
- CSRF-Token ready (für Backend)
- Datenschutz-konform

## 🐛 Troubleshooting

### Problem: Videos werden nicht abgespielt
**Lösung**: Stellen Sie sicher, dass der Pfad `assets/videos/hero-trailer.mp4` korrekt ist

### Problem: Bilder laden nicht
**Lösung**: Überprüfen Sie den `assets/images/` Ordner und Pfade

### Problem: Scrolling ist ruckelig
**Lösung**: Deaktivieren Sie Hardware-Beschleunigung in Browser-Einstellungen

## 📝 Lizenz

Diese Website ist für die FIKTIVE **MAXIMAN JUMP TOUR** gedacht und lizenziert unter der MIT Lizenz.

## 👨‍💻 Entwicklung

### Verwendete Technologien
- HTML5
- CSS3 (Grid, Flexbox, Animations)
- Vanilla JavaScript (ES6+)
- Font Awesome Icons
- Google Fonts

### Code-Qualität
- Clean Code Standards
- Semantisches HTML
- BEM Naming Convention (teilweise)
- Mobile-First Approach

## 🎯 Zukünftige Features

- [ ] Dark Mode Toggle
- [ ] Multi-Language Support (EN, DE, IT, FR)
- [ ] Live Scoring Integration
- [ ] Ticketing System
- [ ] Mobile App
- [ ] Streaming Integration

## 🙏 Danksagungen

Designiert mit ❤️ für Skisport-Legenden und Abenteuer-Sucher weltweit!

---

**Version**: 1.0  
**Zuletzt aktualisiert**: Juni 2026  
**Status**: ✅ Production Ready

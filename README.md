# Lüftungs-Card

Eine Dashboard-Karte für Home Assistant, die Innen- und Außenluft vergleicht und auf einer Skala zeigt, ob Lüften gerade sinnvoll ist.

![Vorschau der Karte in sechs Beispielsituationen](vorschau.png)

Verglichen wird nicht die relative Feuchte (%), sondern die Wassermenge in der Luft (g/m³). Kalte Luft mit 85 % enthält oft viel weniger Wasser als Zimmerluft mit 60 %.

Misst das Gerät drinnen auch CO₂ oder Feinstaub (PM2,5), erkennt die Karte das automatisch und berücksichtigt es.

| Anzeige | Bedeutung |
|---|---|
| **Jetzt lüften** | Drinnen zu feucht und draußen trockener, oder drinnen zu warm und draußen kühler, oder zu viel CO₂ oder Feinstaub in der Raumluft |
| **Möglich** | Das Raumklima passt, Lüften ist nur für frische Luft sinnvoll |
| **Zu lassen** | Lüften würde den Raum feuchter, heißer oder zu trocken machen, oder draußen ist viel Feinstaub |

Zu viel CO₂ geht vor: Ist es draußen gleichzeitig feucht oder heiß, empfiehlt die Karte kurzes Stoßlüften. Ohne CO₂-Sensor sollte man für frische Luft auch bei „Zu lassen“ ab und zu kurz lüften.

## Installation über HACS

1. In HACS **⋮ → Benutzerdefinierte Repositories** öffnen.
2. Den Link zu diesem Repository einfügen und als Typ **Dashboard** wählen.
3. Die **Lüftungs-Card** herunterladen und den Browser neu laden.

## Manuelle Installation

1. `lueftungs-card.js` nach `/config/www/` kopieren.
2. Unter **Einstellungen → Dashboards → ⋮ → Ressourcen** `/local/lueftungs-card.js` als **JavaScript-Modul** hinzufügen.
3. Den Browser neu laden.

## Konfiguration

Im Dashboard-Editor wählst du ein Gerät für drinnen und eines für draußen aus. Temperatur und Luftfeuchtigkeit findet die Karte selbst. Für draußen geht auch ein Wetterdienst.

Kommen die Werte von verschiedenen Geräten oder hat ein Gerät mehrere Temperatursensoren, wähle sie unter **Einzelne Sensoren wählen** aus. Diese Auswahl hat Vorrang vor dem Gerät.

Per YAML geht es mit den einzelnen Sensoren:

```yaml
type: custom:lueftungs-card
name: Wohnzimmer
indoor_temperature: sensor.wohnzimmer_temperatur
indoor_humidity: sensor.wohnzimmer_luftfeuchtigkeit
outdoor_temperature: weather.forecast_home
outdoor_humidity: weather.forecast_home
```

| Option | Standard | Bedeutung |
|---|---|---|
| `indoor_device` | – | Gerät drinnen (wird vom Editor gesetzt) |
| `outdoor_device` | – | Gerät draußen (wird vom Editor gesetzt) |
| `indoor_temperature` | – | Innentemperatur, falls kein Gerät gewählt ist |
| `indoor_humidity` | – | Luftfeuchtigkeit innen, falls kein Gerät gewählt ist |
| `outdoor_temperature` | – | Außentemperatur, falls kein Gerät gewählt ist |
| `outdoor_humidity` | – | Luftfeuchtigkeit außen, falls kein Gerät gewählt ist |
| `indoor_co2` | – | CO₂-Sensor innen (optional) |
| `indoor_pm25` | – | Feinstaubsensor innen (optional) |
| `outdoor_pm25` | – | Feinstaubsensor außen (optional) |
| `name` | `Lüften` | Titel der Karte |
| `humidity_min` | `40` | Darunter gilt die Raumluft als zu trocken (%) |
| `humidity_max` | `60` | Darüber gilt sie als zu feucht (%) |
| `temp_max` | `25` | Darüber gilt der Raum als zu warm (°C) |
| `min_diff` | `1` | Unterschied, ab dem Lüften etwas bringt (g/m³) |
| `co2_max` | `1000` | Darüber gilt die Luft als verbraucht (ppm) |
| `pm25_max` | `25` | Darüber ist zu viel Feinstaub in der Luft (µg/m³) |

Unterstützt werden `sensor`-, `weather`- und `climate`-Entitäten.

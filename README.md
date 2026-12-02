# Home Gym

A phone-friendly home gym trainer: today's session from a weekly plan, guided timers for holds and rests, a log of sessions, weight and pain, and the safety rules of the plan. Spanish and English.

**Everything lives in a Google Sheet:** the exercises, the weekly plan, the safety rules, the settings and the log. Change the sheet and every phone picks it up. Each person has their own sheet, so the same app works for any plan (the first one is a knee rehab plan, *Plan Rodilla*).

## How it fits together

```
Website (GitHub Pages)  <-->  Apps Script in the sheet  <-->  Google Sheet
```

The website opens with a personal link, `…/home-gym-app/?lista=<script address>`. Without one it shows the example plan from `data/plan.json`, and changes stay on that phone.

Anyone with the personal link can read and change that sheet, so share it only with people you trust. Don't put the link in this repository: it is public.

## Setting up a sheet (once per person)

1. Make your own copy of a plan sheet (**File → Make a copy**). It needs the tabs **Ejercicios**, **Semana**, **Seguridad**, **Ajustes** and **Registro**. Clear the rows of **Registro** in the copy, since they are the previous owner's log.
2. In the copy, open **Extensions → Apps Script**.
3. Replace everything in the editor with the contents of [`apps-script/Code.gs`](apps-script/Code.gs) and save.
4. Choose **Deploy → New deployment**, click the gear icon, and pick **Web app**.
5. Set **Execute as** to *Me* and **Who has access** to *Anyone*, then click **Deploy** and authorize it. Google warns that the app isn't verified, because you wrote it yourself: choose **Advanced → Go to … (unsafe)**.
6. Copy the **Web app** address, which ends in `/exec`.
7. Your personal link is the site address plus `?lista=` and that address:
   `https://beajmnz.github.io/home-gym-app/?lista=PASTE_THE_ADDRESS_HERE`

Open the personal link on your phone in Safari, then use **Share → Add to Home Screen** so the icon keeps the link. A phone that already has the icon can paste the link under **Rutina → Tu hoja de Google**.

If you change `Code.gs` later, use **Deploy → Manage deployments → Edit → New version**, which keeps the same address.

## Editing the sheet

Changes reach the phone the next time the app is opened, or within about two minutes while it's open. Columns are found by their heading, so you can move them or add your own, but keep these names. Columns ending in **(EN)** are the English texts; when empty, the Spanish one is shown.

**Ejercicios**, one row per exercise, in the order of the circuit:

| Column | Meaning |
|---|---|
| ID | Short code used in **Semana**. Leave it empty in a new row and it fills in by itself |
| Nombre, Objetivo, Equipo, Instrucciones | Shown in the app. Instrucciones appear during the timer |
| Series, Repeticiones | Sets and reps |
| Mantener (s) | Seconds to hold each rep. 0 means no timer: you tap *Serie hecha* when done |
| Descanso entre reps (s), Descanso entre series (s) | Rests |
| En el circuito | Ticked: part of the strength circuit |
| Por lado | Ticked: reps are per side |
| Flexión máx (°) | Optional. Shows a knee-bend limit during the exercise |

**Semana**, seven rows, Monday first. In **Ejercicios** write what that day runs, separated by commas: `circuito` (every exercise ticked *En el circuito*), exercise IDs such as `bike` or `plat10`, or `descanso` for a rest day. Leave it empty for a day with no timers (a walk, for example). **Nota** is an extra line under the day's plan.

**Seguridad**: one rule per row. **Tipo** is *Aviso* (red) or *Precaución* (amber); **Mostrar en Hoy** also shows it on the Today screen; **Flexión (°)** draws the angle.

**Ajustes**: the plan's name and subtitle, and the rest between exercises.

**Registro** is filled in by the app (sessions done, weight, pain), and you can edit it here too.

Exercises can also be edited, added, reordered and deleted from the app's **Rutina** tab; those changes are written to the sheet.

## What's in this repository

| Path | What it is |
|---|---|
| `index.html`, `styles.css`, `app.js` | The website |
| `apps-script/Code.gs` | The script to paste into the sheet |
| `data/plan.json` | Example plan, used until a sheet is connected |
| `sw.js`, `manifest.webmanifest`, `icon*` | Offline support and Home Screen icon |

The app keeps the last copy of the sheet on the phone, so it works with no signal. Changes made offline are sent when the connection returns.

The site is published with GitHub Pages from the `main` branch, root folder. After changing the website's files, increase `VERSION` in `sw.js` so phones pick up the new version.

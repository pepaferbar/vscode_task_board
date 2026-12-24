// Tabulka plánů přímo v postranním panelu (webview view).
// Úkoly rozdělené do skupin podle aplikace (abecedně, „Bez aplikace“ na konci);
// pořadí uvnitř skupiny přichází z Notion klienta (priorita, pak datum vytvoření).
// Úkol má dva řádky: název | značka stavu a ⋯ úplně vpravo; datum poslední úpravy | priorita zarovnaná doprava se značkou stavu.
// Široký panel (≥ 520 px) má před značkou i text stavu.
// Klik na řádek = zobrazit úkol v záložce (náhled Markdownu),
// značka stavu, tlačítko ⋯ nebo pravý klik = nativní kontextové menu (stav, kopírovat pro Clauda, smazat).
'use strict';
const vscode = require('vscode');
const { ID_STAVU } = require('./parser');

/** Značka a barva (CSS proměnná motivu VS Code) podle stavu. */
const ZNACKY_STAVU = {
    'zadání': ['○', '--vscode-charts-blue'],
    'nápad': ['◇', '--vscode-charts-yellow'],
    'rozpracováno': ['▶', '--vscode-charts-orange'],
    'odloženo': ['⏸', '--vscode-disabledForeground'],
    'hotovo': ['✔', '--vscode-charts-green'],
    'neznámý': ['?', '--vscode-descriptionForeground'],
};

/** Barva priority (CSS proměnná motivu VS Code), barvy jako v Notionu. */
const BARVY_PRIORIT = ['--vscode-charts-red', '--vscode-charts-green', '--vscode-descriptionForeground'];
const BEZ_APLIKACE = 'Bez aplikace';

/** Úkoly → skupiny [{ nazev, ukoly }] podle aplikace; pořadí úkolů ve skupině se zachová. */
function seskupPodleAplikace(ukoly) {
    const skupiny = new Map();
    for (const u of ukoly) {
        const nazev = u.aplikace || BEZ_APLIKACE;
        if (!skupiny.has(nazev)) {
            skupiny.set(nazev, []);
        }
        skupiny.get(nazev).push(u);
    }
    return [...skupiny.entries()]
        .map(([nazev, seznam]) => ({ nazev, ukoly: seznam }))
        .sort((a, b) => (a.nazev === BEZ_APLIKACE) - (b.nazev === BEZ_APLIKACE) || a.nazev.localeCompare(b.nazev, 'cs'));
}

function esc(s) {
    return String(s || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function nonce() {
    let s = '';
    const znaky = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    for (let i = 0; i < 32; i++) {
        s += znaky.charAt(Math.floor(Math.random() * znaky.length));
    }
    return s;
}

class TabulkaPlanu {
    /** @param {{priOtevreni: (id: string) => void, priZobrazeni: () => void}} udalosti */
    constructor(udalosti) {
        this.udalosti = udalosti;
        this.view = undefined;
        this.ukoly = [];
        this.zprava = undefined;
        this.poznamka = undefined;
        this.badge = undefined;
    }

    /** Volá VS Code, když se panel poprvé zobrazí (nebo po znovuotevření). */
    resolveWebviewView(view) {
        this.view = view;
        view.webview.options = { enableScripts: true };
        view.webview.onDidReceiveMessage((m) => {
            if (m && m.typ === 'otevrit' && m.id) {
                this.udalosti.priOtevreni(String(m.id));
            }
        });
        // Při každém zobrazení panelu načíst čerstvá data z Notionu
        view.onDidChangeVisibility(() => {
            if (view.visible) {
                this.udalosti.priZobrazeni();
            }
        });
        view.onDidDispose(() => {
            this.view = undefined;
        });
        view.badge = this.badge;
        this._vykresli();
    }

    /** Nová data z Notionu – překreslí tabulku, pokud je panel otevřený. */
    aktualizuj(ukoly, zprava, poznamka) {
        this.ukoly = ukoly;
        this.zprava = zprava;
        this.poznamka = poznamka; // drobný text pod tabulkou (např. počet skrytých hotových)
        if (this.view) {
            this._vykresli();
        }
    }

    /** Číslo na ikoně v activity baru (u webview panelu jen po jeho otevření). */
    nastavOdznak(badge) {
        this.badge = badge;
        if (this.view) {
            this.view.badge = badge;
        }
    }

    _vykresli() {
        const n = nonce();
        const radek = (u) => {
            const [znacka, barva] = ZNACKY_STAVU[u.stavKlic] || ZNACKY_STAVU['neznámý'];
            const priorita = u.priorita
                ? `<span class="priorita" style="color: var(${BARVY_PRIORIT[u.poradiPriority] || BARVY_PRIORIT[2]})">${esc(u.priorita)}</span>`
                : '';
            const tip = [u.plan, u.aplikace, u.stav, u.priorita && `Priorita: ${u.priorita}`, u.upraveno && `Upraveno: ${u.upraveno}`, u.datum && `Vytvořeno: ${u.datum}`]
                .filter(Boolean)
                .join('\n');
            // Kontext pro pravý klik (menu webview/context v package.json)
            const kontext = esc(JSON.stringify({ webviewSection: 'ukol', id: u.id, stavId: ID_STAVU[u.stavKlic] || 'neznamy', preventDefaultContextMenuItems: true }));
            return `<tr class="ukol" data-id="${esc(u.id)}" data-vscode-context="${kontext}" tabindex="0" title="${esc(tip)}">
  <td><div class="mrizka">
    <div class="plan">${esc(u.plan)}</div>
    <div class="stav"><span class="siroky">${esc(u.stav)}</span><span class="znacka" title="Akce (změnit stav…)" style="color: var(${barva})">${znacka}</span></div>
    <button class="tlacitko" title="Akce">⋯</button>
    <div class="pod"><span>${esc(u.upraveno)}</span>${priorita}</div>
  </div></td>
</tr>`;
        };
        const radky = seskupPodleAplikace(this.ukoly)
            .map(
                (sk) => `<tr class="skupina"><td>${esc(sk.nazev)} <span class="pocet">${sk.ukoly.length}</span></td></tr>
${sk.ukoly.map(radek).join('\n')}`,
            )
            .join('\n');

        this.view.webview.html = `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${n}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); padding: 0 6px 8px; }
  .zprava { color: var(--vscode-descriptionForeground); padding: 8px 4px; }
  .poznamka { color: var(--vscode-descriptionForeground); font-size: .9em; padding: 6px 4px 0; }
  table { border-collapse: collapse; width: 100%; }
  td { text-align: left; padding: 4px 6px; border-bottom: 1px solid var(--vscode-editorWidget-border, rgba(128,128,128,.25)); vertical-align: top; }
  tbody tr.ukol { cursor: pointer; }
  tbody tr.ukol:hover { background: var(--vscode-list-hoverBackground); }
  tr.skupina td { font-weight: 600; font-size: .85em; text-transform: uppercase; letter-spacing: .04em; color: var(--vscode-descriptionForeground); padding-top: 12px; border-bottom: 1px solid var(--vscode-focusBorder, rgba(128,128,128,.5)); }
  tbody tr.skupina:first-child td { padding-top: 6px; }
  .pocet { font-weight: normal; opacity: .8; margin-left: 4px; }
  .priorita { font-size: .9em; }
  tbody tr:focus { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
  .mrizka { display: grid; grid-template-columns: 1fr auto auto; }
  .plan { font-weight: 600; overflow-wrap: anywhere; }
  /* Datum a priorita přes první dva sloupce – priorita končí pod značkou stavu, ne pod ⋯ */
  .pod { grid-column: 1 / 3; display: flex; justify-content: space-between; gap: 8px; padding-right: 3px; font-weight: normal; font-size: .9em; color: var(--vscode-descriptionForeground); margin-top: 2px; }
  .stav { white-space: nowrap; padding-left: 8px; }
  .znacka { display: inline-block; box-sizing: border-box; width: 1.4em; padding-right: 3px; text-align: right; cursor: pointer; border-radius: 3px; }
  .znacka:hover { background: var(--vscode-toolbar-hoverBackground); }
  .tlacitko { align-self: start; visibility: hidden; background: none; border: none; color: var(--vscode-foreground); cursor: pointer; padding: 0 4px; border-radius: 3px; font-size: 1.1em; line-height: 1.2; }
  tr:hover .tlacitko, tr:focus-within .tlacitko { visibility: visible; }
  .tlacitko:hover { background: var(--vscode-toolbar-hoverBackground); }
  /* Text stavu jen v širokém panelu */
  .siroky { display: none; }
  @media (min-width: 520px) {
    .siroky { display: inline; }
  }
</style>
</head>
<body>
${this.zprava ? `<p class="zprava">${esc(this.zprava)}</p>` : ''}
${this.ukoly.length ? `<table>
<tbody>
${radky}
</tbody>
</table>` : ''}
${this.poznamka ? `<p class="poznamka">${esc(this.poznamka)}</p>` : ''}
<script nonce="${n}">
  const vscode = acquireVsCodeApi();
  const posli = (typ, tr) => vscode.postMessage({ typ, id: tr.dataset.id });
  document.querySelectorAll('tbody tr.ukol').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      const prvek = e.target.closest('.znacka, .tlacitko');
      if (prvek) {
        // Značka stavu i ⋯ = stejné nativní menu jako pravý klik (umí zašedlé položky) – vyvolá se
        // událost contextmenu; VS Code ji zachytí a vezme kontext z data-vscode-context řádku
        const r = prvek.getBoundingClientRect();
        prvek.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left, clientY: r.bottom }));
      }
      else { posli('otevrit', tr); }
    });
    tr.addEventListener('keydown', (e) => {
      if (e.target !== tr) { return; }
      if (e.key === 'Enter') { posli('otevrit', tr); }
    });
  });
</script>
</body>
</html>`;
    }
}

module.exports = { TabulkaPlanu };

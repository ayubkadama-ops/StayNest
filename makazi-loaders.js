// <makazi-loader variant="drop|lights|draw|radar|fill|orbit" size="96"></makazi-loader>
(() => {
const B="M279.2 209.4L271.2 210.1L262.8 214.4L257.1 219.6L251.8 228.6L247.8 216.1L246.5 215.8L230.1 223.2L208.5 234.9L187.5 248.2L163.0 266.8L144.2 283.1L128.9 298.9L128.9 300.0L149.6 315.0L155.2 319.9L158.0 321.2L166.5 322.2L170.0 321.6L174.2 319.6L202.2 294.9L232.2 265.4L259.0 235.5L276.9 213.4ZM227.9 166.4L168.4 113.8L164.5 111.2L104.1 166.6L104.9 205.8L105.6 203.6L108.1 185.8L112.8 176.8L119.2 171.0L144.2 152.9L151.4 148.4L160.6 144.0L164.1 143.4L171.4 144.0L182.4 148.9L208.8 166.0L227.5 180.9L228.5 180.2ZM257.9 61.8L248.5 54.1L232.6 44.2L214.5 36.2L195.2 30.4L183.1 28.1L167.9 26.9L144.8 28.2L130.5 31.2L118.1 35.4L107.0 40.4L96.8 46.1L88.1 51.9L77.5 60.5L68.4 69.6L60.2 79.5L53.2 90.4L48.1 100.1L43.4 112.1L40.1 123.6L37.2 146.5L37.2 157.4L38.6 173.5L40.1 183.0L43.2 195.1L48.0 207.9L52.2 216.6L60.4 229.5L67.2 237.9L75.0 245.8L83.0 251.9L105.4 231.4L105.2 230.5L97.0 224.5L87.9 214.9L82.1 206.2L76.9 194.5L74.1 184.8L73.2 173.0L75.0 161.1L79.0 151.4L83.0 145.1L144.6 87.9L152.4 81.2L160.4 77.8L169.1 77.5L177.4 80.1L246.1 144.2L253.5 155.2L256.8 163.8L258.4 172.8L258.1 181.8L257.1 186.1L257.8 187.2L285.0 196.6L289.5 183.0L292.9 162.1L292.9 138.5L289.6 116.2L285.4 102.5L279.8 89.9L270.8 75.9Z", N=['M145.1 179.9L144.9 195.6L160.9 195.9L161.1 180.1Z', 'M169.9 179.8L169.2 180.8L169.4 195.8L185.4 196.0L186.0 195.0L185.8 180.1L184.2 179.5Z', 'M145.2 155.9L144.9 171.8L160.6 172.1L161.2 171.0L161.1 156.2Z', 'M169.2 156.4L169.8 172.1L184.4 172.4L185.8 171.8L186.0 159.2L185.4 155.9L172.8 155.6Z'], T="M260.9 203.9L249.8 200.8L241.5 196.4L239.2 196.4L239.2 198.8L241.9 204.9L241.2 206.2L225.8 210.2L200.5 218.5L182.0 226.2L165.6 234.5L152.8 242.4L120.4 266.4L106.0 278.8L106.0 281.0L119.9 293.0L122.4 293.0L135.2 280.0L151.8 265.4L168.6 252.2L186.6 240.1L200.2 232.0L221.1 221.4L236.6 214.6L260.9 206.1Z", G="#1fb581";
const base=`<path class="ink" d="${B}"/>`, road=`<path class="road" fill="${G}" d="${T}"/>`;
const wins=N.map((d,i)=>`<path class="ink w" style="animation-delay:${[0,.2,.6,.4][i]}s" d="${d}"/>`).join('');
const mark=base+wins+road;
const V={
drop:[`<ellipse class="rp" cx="165" cy="335" rx="150" ry="28" fill="none" stroke="${G}" stroke-width="7"/><ellipse class="sh" cx="165" cy="335" rx="70" ry="10" fill="${G}"/><g class="pin">${base}${wins}<path fill="${G}" opacity=".25" d="${T}"/><g class="gl">${road}</g></g>`,
 `.pin{animation:drop 1.8s infinite;transform-origin:165px 322px}.sh,.rp{transform-origin:165px 335px;animation:sh 1.8s infinite}.rp{animation-name:rp;opacity:0}.pin .w{animation:wl 1.8s infinite;animation-delay:0s!important}
 @keyframes drop{0%{transform:translateY(-75px);opacity:0;animation-timing-function:cubic-bezier(.5,0,1,.6)}8%{opacity:1}28%{transform:none}33%{transform:scale(1.08,.91)}39%{transform:scale(.98,1.02);animation-timing-function:cubic-bezier(0,.4,.5,1)}50%{transform:translateY(-7px);animation-timing-function:cubic-bezier(.5,0,1,.6)}61%{transform:none}65%{transform:scale(1.03,.97)}69%{transform:none;animation-timing-function:cubic-bezier(0,.4,.5,1)}75%{transform:translateY(-7px);animation-timing-function:cubic-bezier(.5,0,1,.6)}81%{transform:none}84%{transform:scale(1.01,.99)}87%,92%{transform:none;opacity:1}100%{transform:translateY(-75px);opacity:0}}
 @keyframes sh{0%,100%{transform:scale(.3);opacity:0}28%,92%{transform:scale(1);opacity:.55}50%{transform:scale(.6);opacity:.35}}
 @keyframes rp{0%,28%{transform:scale(.2);opacity:0}31%{opacity:1}65%,100%{transform:scale(1.25);opacity:0}}
 .gl{animation:gl 1.8s infinite}.gl .road{animation:drive 1.8s infinite}
 @keyframes drive{0%,28%{clip-path:inset(0 100% 0 0);opacity:1}60%,92%{clip-path:inset(0);opacity:1}100%{clip-path:inset(0);opacity:0}}
 @keyframes gl{0%,40%{filter:drop-shadow(0 0 0 ${G})}65%,92%{filter:drop-shadow(0 0 7px #4dffb8) drop-shadow(0 0 14px ${G})}100%{filter:drop-shadow(0 0 0 ${G})}}
 @keyframes wl{0%,30%{fill:var(--c)}38%,92%{fill:#ffc94d}100%{fill:var(--c)}}`],
lights:[mark,`.w{animation:on 1.6s infinite}@keyframes on{0%,15%{opacity:.1}30%,75%{opacity:1;fill:#ffc94d}100%{opacity:.1}}`],
draw:[`<g class="d">${mark}</g>`,
 `.d path{stroke:${G};stroke-width:4;stroke-dasharray:1400;animation:draw 2.4s ease-in-out infinite!important;animation-delay:0s!important}
 @keyframes draw{0%{stroke-dashoffset:1400;fill-opacity:0}55%{stroke-dashoffset:0;fill-opacity:0}75%,88%{stroke-dashoffset:0;fill-opacity:1;opacity:1}100%{fill-opacity:1;opacity:0}}`],
radar:[[0,.6,1.2].map(d=>`<circle class="r" style="animation-delay:${d}s" cx="165" cy="175" r="190" fill="none" stroke="${G}" stroke-width="8"/>`).join('')+`<g class="p">${mark}</g>`,
 `.r{transform-origin:165px 175px;animation:r 1.8s ease-out infinite both}.p{transform-origin:165px 175px;transform:scale(.7)}@keyframes r{0%{transform:scale(.4);opacity:1}100%{transform:scale(1.05);opacity:0}}`],
fill:[`<g opacity=".18">${mark}</g><g class="f">${mark}</g>`,
 `.f{animation:f 2s ease-in-out infinite}@keyframes f{0%{clip-path:inset(100% 0 0 0);opacity:1}65%,85%{clip-path:inset(0);opacity:1}100%{clip-path:inset(0);opacity:0}}`],
orbit:[`<g transform="translate(49.5 52.5) scale(.7)">${mark}</g><g class="o"><circle cx="165" cy="175" r="170" fill="none" stroke="${G}" stroke-width="6" stroke-dasharray="4 26" opacity=".6"/><path fill="${G}" d="M165 -18L193 8V36H137V8Z"/></g>`,
 `.o{transform-origin:165px 175px;animation:o 2s linear infinite}@keyframes o{to{transform:rotate(360deg)}}`]};
class MakaziLoader extends HTMLElement{
 connectedCallback(){
  if(this.shadowRoot)return;
  const [svg,css]=V[this.getAttribute('variant')]||V.drop, s=Number(this.getAttribute('size'))||96;
  this.setAttribute('role','status');this.setAttribute('aria-label','Loading');
  this.attachShadow({mode:'open'}).innerHTML=`<style>:host{display:inline-block;width:${s}px;height:${s}px;--c:var(--ml-ink,#0b4f3a)}
@media (prefers-color-scheme:dark){:host{--c:var(--ml-ink,#fff)}}svg{width:100%;height:100%;overflow:visible}.ink{fill:var(--c);fill-rule:evenodd}
${css}@media (prefers-reduced-motion:reduce){*{animation:none!important}svg{animation:breathe 2s infinite alternate!important}}@keyframes breathe{to{opacity:.5}}</style><svg viewBox="-35 -35 400 420" aria-hidden="true">${svg}</svg>`;
 }
}
if(!customElements.get('makazi-loader'))customElements.define('makazi-loader',MakaziLoader);
})();

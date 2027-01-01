// Original side-on birds. The wings pivot at the shoulder independently of
// the head, tail and answer pennant. Mirror only the bird artwork on return.
export const bird = `
<svg class="flier" viewBox="0 0 132 98" aria-hidden="true" fill="none" stroke="#131529" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
  <g class="far-wing">
    <path fill="var(--shade)" d="M60 51Q22 27 39 7q5-4 12 7 0-17 11-8l12 24 2 19Z"/>
  </g>
  <path fill="var(--shade)" d="M45 56 16 41q-12-5-8 5l9 12-8 4q-7 8 5 8l18-1-3 6q-1 7 9 4l17-11Z"/>
  <path fill="#ffad23" d="m58 71-14 11q-6 6 3 6l12-4 7-8m5 1-10 8q-5 8 6 6l14-10"/>
  <path fill="var(--plume)" d="M35 49q7-16 31-19l-5-8q-2-7 8-4l8 4q-1-15 13-3 28 3 25 33-4 30-35 32-33 3-49-18Z"/>
  <path fill="#fff8dc" stroke="none" d="M54 77q2-13 18-15 14-1 16-14 1-10 16-10l8 12q-4 26-27 31-21 3-31-4Z"/>
  <path fill="#ffac19" d="m105 45 22 5q6 3 0 7l-19 6-5-7Z"/>
  <path d="m108 55 14-1" stroke-width="2.4"/>
  <ellipse cx="93" cy="38" rx="15" ry="17" fill="white"/>
  <ellipse cx="98" cy="39" rx="7.5" ry="10.5" fill="#101223" stroke="none"/>
  <circle cx="100" cy="35" r="3" stroke="none" fill="white"/>
  <path d="m78 55 6 2" stroke="#f98065" stroke-width="5"/>
  <g class="near-wing">
    <path fill="var(--plume)" d="M69 53Q66 31 28 11q-10-5-9 7l7 14q-12-7-12 3 0 8 13 17-10 1-5 9 8 10 32 10 14-1 15-18Z"/>
    <path fill="var(--shade)" stroke="none" d="M65 58Q47 66 22 40l9 15q-13-1-5 7 26 14 39-4Z"/>
    <path d="m26 32 13 11m-12 9 14 6" stroke-width="2.6"/>
    <path d="M34 21q10 5 17 12" stroke="white" opacity=".72" stroke-width="4"/>
  </g>
</svg>`;

const paths = {
  sight: '<circle cx="12" cy="12" r="8"/><path d="M12 1v6m0 10v6M1 12h6m10 0h6"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="4"/>',
  play: '<path d="m7 4 12 8-12 8Z" fill="currentColor"/>',
  on: '<path d="M3 9h4l5-4v14l-5-4H3Z"/><path d="M16 8q4 4 0 8m3-11q7 7 0 14"/>',
  off: '<path d="M3 9h4l5-4v14l-5-4H3Zm13 0 6 6m0-6-6 6"/>',
  star: '<path fill="#ffe42f" d="m12 2 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z"/>',
  arrow: '<path d="M3 12h17m-6-6 6 6-6 6"/>',
  again: '<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',
  correct: '<path d="m4 12 5 5L20 6" stroke-width="3"/>',
  miss: '<path d="m6 6 12 12M18 6 6 18" stroke-width="3"/>'
};
export function icon(name) {
  return `<svg viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

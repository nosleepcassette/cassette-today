/* worker.js: renders a style off the main thread so the page never freezes. */
importScripts("natalbeat.js");
self.onmessage = ({ data }) => {
  const { id, chart, style } = data;
  const A = NB.analyse(chart), comp = NB.compose(A, style);
  const { L, R, sec } = NB.render(A, comp, 42, p => self.postMessage({ id, progress: p }));
  self.postMessage({ id, done: true, L, R, sec }, [L.buffer, R.buffer]);
};

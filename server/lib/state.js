// State bersama: log, hasil pencarian, dan "menunggu kamu".
const state = { log: [], jobs: [], busy: false, waiting: null, stop: false };
let resolver = null;

function log(msg) {
  state.log.push(new Date().toLocaleTimeString('id-ID') + '  ' + msg);
  if (state.log.length > 300) state.log.shift();
  console.log(msg);
}
function waitUser(info) {
  state.waiting = info;
  return new Promise(r => { resolver = r; });
}
function answer(a) {
  if (!resolver) return;
  const r = resolver; resolver = null; state.waiting = null; r(a);
}
module.exports = { state, log, waitUser, answer };

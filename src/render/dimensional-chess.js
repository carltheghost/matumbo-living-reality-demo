/** 4D controls for the existing ChessArena. No renderer, canvas or animation loop. */
import {createDimensionalChessSession,square4D} from '../domains/chess-4d-session.js';
import {coords} from '../domains/chess-4d.js';
import {createOutcomeContracts} from '../domains/outcome-contracts.js';
const role={p:'Pawn',n:'Knight',b:'Bishop',r:'Rook',q:'Queen',k:'King'};
export function describeDimensionalChess(view){
  const side=view.turn==='w'?'White':'Black';
  if(view.gameOver)return view.winner?`${view.winner==='w'?'White':'Black'} wins · 4D match complete`:'Draw · 4D stalemate';
  return `${view.check?'CHECK · ':''}${side} to move · 4D · Z${view.z} W${view.w}`;
}
export function mountDimensionalChess({documentRoot=document,host,onChange=()=>{}}={}){
  if(!documentRoot||!host)throw new TypeError('4D chess requires the existing arena host');
  const root=documentRoot.createElement('section');root.className='dimensional-chess-controls';root.hidden=true;
  root.innerHTML=`<style>.dimensional-chess-controls{margin-top:10px;padding:10px;border:1px solid #456980;border-radius:10px;max-width:100%;font-size:12px}.dimensional-chess-controls[hidden]{display:none}.dimensional-chess-controls .dc-row{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}.dimensional-chess-controls label{display:grid;gap:4px;max-width:100%;flex:1;min-width:110px}.dimensional-chess-controls select,.dimensional-chess-controls button,.dimensional-chess-controls input{min-height:44px;max-width:100%;min-width:0}.dimensional-chess-controls select,.dimensional-chess-controls button{background:#102332;color:#eef6ff;border:1px solid #6589a0;border-radius:7px;padding:6px}.dimensional-chess-controls button:focus-visible,.dimensional-chess-controls select:focus-visible,.dimensional-chess-controls input:focus-visible{outline:3px solid #ffe3a0;outline-offset:2px}.dimensional-chess-controls p{margin:6px 0;overflow-wrap:anywhere}</style>
    <p data-dc-status role="status" aria-live="polite"></p>
    <div class="dc-row"><label>Z slice <output data-dc-z-output>3</output><input aria-label="4D Z slice" data-dc-z type="range" min="0" max="7" step="1" value="3"></label><label>W slice <output data-dc-w-output>3</output><input aria-label="4D W slice" data-dc-w type="range" min="0" max="7" step="1" value="3"></label></div>
    <div class="dc-row"><label>Piece on this slice<select data-dc-piece aria-label="4D piece"></select></label><label>Legal destination<select data-dc-destination aria-label="4D legal destination"></select></label><button type="button" data-dc-move>Move</button></div>
    <div class="dc-row"><button type="button" data-dc-undo>Undo 4D move</button><button type="button" data-dc-redo>Redo 4D move</button></div>
    <details><summary>4D guide and local contract rehearsal</summary><p>Play two players on the existing board. Choose a piece, then a highlighted square or a legal destination. Z and W select one of 64 slices. Every royal king must stay safe. Pawns advance on their Y or W axis; castling and en passant are not part of this variant.</p><p>Classic 2D/3D games keep their own position when you change views. This 4D game stays in this page session.</p><div class="dc-row"><button type="button" data-dc-contract="game">Stage game outcome contract</button><button type="button" data-dc-contract="move">Stage next-move Knight contract</button></div><p data-dc-contract-status role="status">Local rehearsal only · no stake, wallet or transfer.</p></details>`;
  host.append(root);const $=name=>root.querySelector('[data-dc-'+name+']');
  let alive=true,desk=createOutcomeContracts({seed:'matumbo-chess-4d'}),contractCount=0,gameSerial=1;
  const option=(label,value)=>{const node=documentRoot.createElement('option');node.textContent=label;node.value=String(value);return node;};
  function refresh(view){
    if(!alive)return;root.hidden=!view.active;
    $('status').textContent=`${describeDimensionalChess(view)} · ${view.counts.w} white / ${view.counts.b} black pieces`;
    for(const axis of ['z','w']){$(axis).value=String(view[axis]);$(axis+'-output').textContent=String(view[axis]);}
    const picker=$('piece');picker.replaceChildren(option('Select a piece',''));
    for(const p of view.pieces.filter(p=>p.color===view.turn))picker.append(option(`${role[p.type]} ${square4D([p.x,p.y])}${p.type==='p'?' · '+p.axis.toUpperCase()+' pawn':''}`,p.key));
    picker.value=view.selected===null?'':String(view.selected);picker.disabled=view.gameOver;
    const destinations=$('destination');destinations.replaceChildren(option(view.moves.length?'Choose a legal move':'Select a piece first',''));
    for(const move of view.moves){const q=coords(move.to);destinations.append(option(`${move.capture?'Capture':'Move'} ${square4D(q)} · Z${q[2]} W${q[3]}`,move.to));}
    destinations.disabled=!view.moves.length;$('move').disabled=!view.moves.length;
    $('undo').disabled=!view.canUndo;$('redo').disabled=!view.canRedo;
    if(view.active)onChange(view);
  }
  const session=createDimensionalChessSession({onChange:refresh});
  for(const axis of ['z','w'])$(axis).addEventListener('input',event=>session.setSlice(axis,Number(event.target.value)));
  $('piece').addEventListener('change',event=>{if(event.target.value!=='')session.select(Number(event.target.value));});
  $('move').addEventListener('click',()=>{if($('destination').value!=='')session.move(Number($('destination').value));});
  $('undo').addEventListener('click',session.undo);$('redo').addEventListener('click',session.redo);
  root.querySelectorAll('[data-dc-contract]').forEach(button=>button.addEventListener('click',()=>{
    if(contractCount>=32){$('contract-status').textContent='This page session holds the maximum 32 rehearsal contracts.';return;}
    const view=session.view(),kind=button.dataset.dcContract;
    const contract=desk.createContract({eventId:`chess:4d:game-${gameSerial}:${kind==='move'?'ply-'+view.ply:'outcome'}:${contractCount+1}`,
      eventLabel:kind==='move'?`4D game ${gameSerial}, next move at ply ${view.ply}`:`4D game ${gameSerial} outcome`,
      outcomes:kind==='move'?['NEXT-MOVE-KNIGHT','OTHER']:['WHITE','BLACK'],creator:'local-player'});
    contractCount++;$('contract-status').textContent=`Rehearsal contract ${contract.id} staged for game ${gameSerial}${kind==='move'?`, ply ${view.ply}`:''}. No stake or transfer.`;
  }));
  refresh(session.view());
  return {...session,newGame:()=>{gameSerial++;return session.newGame();},destroy:()=>{alive=false;root.remove();}};
}

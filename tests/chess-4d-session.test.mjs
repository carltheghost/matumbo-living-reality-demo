import test from 'node:test';
import assert from 'node:assert/strict';
import {createDimensionalChessSession} from '../src/domains/chess-4d-session.js';
import {key,coords} from '../src/domains/chess-4d.js';

test('slice navigation and mode changes preserve one 4D position with full undo and redo',()=>{
  const session=createDimensionalChessSession();
  assert.equal(session.tap('e2'),false,'inactive variant cannot receive board input');
  session.activate(true);assert.equal(session.tap('e2'),true);assert.equal(session.tap('e3'),true);
  const moved=session.getSnapshot();assert.equal(moved.state.ply,1);assert.equal(moved.state.board[key(4,2,3,3)].type,'p');
  session.activate(false);session.activate(true);assert.deepEqual(session.getSnapshot().state,moved.state);
  assert.equal(session.undo(),true);assert.equal(session.getSnapshot().state.board[key(4,1,3,3)].type,'p');
  assert.equal(session.redo(),true);assert.deepEqual(session.getSnapshot().state,moved.state);
});
test('every displayed slice is bounded and invalid coordinates never change selection or game',()=>{
  const session=createDimensionalChessSession();session.activate(true);session.tap('e2');
  const before=session.getSnapshot();
  for(const bad of [-1,8,1.5,NaN,Infinity]){assert.equal(session.setSlice('z',bad),false);assert.equal(session.setSlice('w',bad),false);}
  assert.equal(session.setSlice('unknown',1),false);assert.deepEqual(session.getSnapshot(),before);
  for(let z=0;z<8;z++)for(let w=0;w<8;w++){
    session.setSlice('z',z);session.setSlice('w',w);const view=session.view();
    assert.ok(view.pieces.length<=64);assert.ok(view.pieces.every(p=>p.z===z&&p.w===w));
  }
});
test('cross-slice moves follow the destination and can be selected by keyboard-facing cell IDs',()=>{
  const session=createDimensionalChessSession();session.activate(true);
  const state=session.getSnapshot().state;
  let chosen;
  for(const from of state.board.keys()){
    if(state.board[from]?.color!=='w')continue;
    session.select(from);const move=session.view().moves.find(move=>{const a=coords(from),b=coords(move.to);return a[2]!==b[2]||a[3]!==b[3];});
    if(move){chosen=move;break;}
  }
  assert.ok(chosen);assert.equal(session.move(chosen.to),true);
  const view=session.view(),q=coords(chosen.to);assert.equal(view.z,q[2]);assert.equal(view.w,q[3]);assert.equal(view.selected,null);
  const snapshot=session.getSnapshot();snapshot.state.board.fill(null);assert.equal(session.view().counts.w,448,'inspection copies cannot edit the live game');
});
test('new game and resign affect only the local variant session',()=>{
  const one=createDimensionalChessSession(),other=createDimensionalChessSession();one.activate(true);one.resign();
  assert.equal(one.view().gameOver,true);assert.equal(one.view().winner,'b');assert.equal(one.tap('e2'),false);
  assert.equal(other.view().gameOver,false);one.newGame();assert.equal(one.view().gameOver,false);assert.equal(one.view().ply,0);
});

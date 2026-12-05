import test from "node:test";
import assert from "node:assert/strict";
import {createDimensionalChessState,legalMoves4D,applyDimensionalMove,undoDimensionalMove,redoDimensionalMove,countPieces,coords,key,DIMENSIONAL_RULES,hasLegalMove4D,isCheck4D} from "../src/domains/chess-4d.js";

test("4D board has 4096 cells and 448 pieces per side",()=>{
  const s=createDimensionalChessState();
  assert.equal(s.board.length,4096);
  assert.deepEqual(countPieces(s),{w:448,b:448});
});

test("4D coordinate encoding is reversible",()=>{
  for(const q of [[0,0,0,0],[7,7,7,7],[3,4,5,6]]) assert.deepEqual(coords(key(...q)),q);
});

test("4D rules expose the native hypercube movement model",()=>{
  assert.equal(DIMENSIONAL_RULES.cells,4096);
  assert.match(DIMENSIONAL_RULES.king,/80/);
  const s=createDimensionalChessState();
  const moves=legalMoves4D(s);
  assert.ok(moves.length>0);
  assert.ok(moves.some(m=>coords(m.from)[3]!==coords(m.to)[3]||coords(m.from)[2]!==coords(m.to)[2]));
});

test("a legal 4D move changes turn and preserves piece accounting",()=>{
  const s=createDimensionalChessState();
  const from=key(4,1,3,3);
  const to=key(4,2,3,3);
  assert.ok(legalMoves4D(s,from).some(m=>m.to===to));
  const r=applyDimensionalMove(s,from,to);
  assert.equal(r.accepted,true);
  assert.equal(r.state.turn,"b");
  assert.equal(r.state.ply,1);
  assert.equal(countPieces(r.state).w+countPieces(r.state).b,896);
});

// CI smoke coverage: native 4D rules remain dependency-free.


test("4D rook can move across the Z axis",()=>{
  const s=createDimensionalChessState();
  s.board.fill(null);
  s.board[key(0,0,0,0)]={type:"k",color:"w",axis:"y"};
  s.board[key(7,7,7,7)]={type:"k",color:"b",axis:"y"};
  const from=key(4,4,3,3),to=key(4,4,4,3);
  s.board[from]={type:"r",color:"w",axis:"y"};
  assert.ok(legalMoves4D(s,from).some(m=>m.to===to));
  const r=applyDimensionalMove(s,from,to);
  assert.equal(r.accepted,true);
  assert.deepEqual(coords(r.state.lastMove.to),[4,4,4,3]);
});

test("4D moves support undo and redo",()=>{
  const s=createDimensionalChessState();
  const from=key(4,1,3,3),to=key(4,2,3,3);
  const moved=applyDimensionalMove(s,from,to).state;
  const undone=undoDimensionalMove(moved);
  assert.equal(undone.changed,true);
  assert.equal(undone.state.board[from]?.type,"p");
  assert.equal(undone.state.board[to],null);
  const redone=redoDimensionalMove(undone.state);
  assert.equal(redone.changed,true);
  assert.equal(redone.state.board[from],null);
  assert.equal(redone.state.board[to]?.type,"p");
});

function empty(turn='w'){const s=createDimensionalChessState();s.board.fill(null);s.turn=turn;return s;}
test('W-oriented pawns attack royal squares along W while preserving Y and Z',()=>{
  for(const color of ['w','b']){const s=empty(color),enemy=color==='w'?'b':'w',dir=enemy==='w'?1:-1;
    const from=key(4,2,3,3),to=key(4,3,3,3);s.board[from]={type:'k',color};
    s.board[key(0,7,7,7)]={type:'k',color:enemy};
    s.board[key(3,3,3,3-dir)]={type:'p',color:enemy,axis:'w'};
    assert.ok(!legalMoves4D(s,from).some(m=>m.to===to));
    assert.equal(applyDimensionalMove(s,from,to).accepted,false);
  }
});
test('whole-position legal moves equal per-piece moves and cannot expose a royal king',()=>{
  const s=empty();s.board[key(0,0,0,0)]={type:'k',color:'w'};s.board[key(7,7,7,7)]={type:'k',color:'b'};
  const from=key(0,1,0,0);s.board[from]={type:'r',color:'w'};s.board[key(0,7,0,0)]={type:'r',color:'b'};
  const all=legalMoves4D(s);assert.ok(!all.some(m=>m.from===from&&m.to===key(1,1,0,0)));
  assert.deepEqual(all.filter(m=>m.from===from),legalMoves4D(s,from));
  for(const move of all)assert.equal(applyDimensionalMove(s,move.from,move.to).accepted,true);
});
test('terminal adjudication uses legal replies and distinguishes checkmate from stalemate',()=>{
  for(const mate of [true,false]){const s=empty('b');s.board[0]={type:'k',color:'w'};
    for(let mask=1;mask<16;mask++){const q=[0,1,2,3].map(i=>(mask>>i)&1);if(mask===1)continue;
      s.board[key(...q.map(v=>v*(mate?1:2)))]={type:mate?'q':'k',color:'b'};}
    if(mate)s.board[key(7,7,7,7)]={type:'k',color:'b'};
    const from=key(mate?2:3,0,0,0),to=key(mate?1:2,0,0,0);s.board[from]={type:mate?'q':'k',color:'b'};
    const result=applyDimensionalMove(s,from,to);assert.equal(result.accepted,true);
    assert.equal(result.state.gameOver,true);assert.equal(result.state.winner,mate?'b':null);
    assert.equal(isCheck4D(result.state),mate);assert.equal(hasLegalMove4D({...result.state,gameOver:false}),false);
    assert.equal(applyDimensionalMove(result.state,0,key(1,0,0,0)).accepted,false);
  }
});
test('royal kings are never capturable and rejected terminal moves leave state unchanged',()=>{
  const s=empty();s.board[0]={type:'k',color:'w'};s.board[key(7,7,7,7)]={type:'k',color:'b'};
  const from=key(6,7,7,7);s.board[from]={type:'r',color:'w'};
  assert.equal(applyDimensionalMove(s,from,key(7,7,7,7)).accepted,false);
  s.gameOver=true;const before=structuredClone(s),r=applyDimensionalMove(s,from,key(5,7,7,7));
  assert.equal(r.state,s);assert.deepEqual(s,before);
});

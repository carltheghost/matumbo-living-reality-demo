/** One session of the 4D variant. The existing arena owns drawing and input. */
import {createDimensionalChessState,legalMoves4D,applyDimensionalMove,undoDimensionalMove,redoDimensionalMove,coords,key,slicePieces,countPieces,isCheck4D} from './chess-4d.js';
const copy=value=>structuredClone(value);
export const square4D=q=>String.fromCharCode(97+q[0])+(q[1]+1);
export function createDimensionalChessSession({onChange=()=>{}}={}){
  let state=createDimensionalChessState(),z=3,w=3,selected=null,moves=[],active=false;
  const view=()=>({active,z,w,selected,turn:state.turn,ply:state.ply,gameOver:state.gameOver,winner:state.winner,
    check:isCheck4D(state),counts:countPieces(state),pieces:slicePieces(state,z,w),moves:copy(moves),history:copy(state.history),
    canUndo:state.undoStack.length>0,canRedo:state.redoStack.length>0});
  const emit=()=>{const v=view();onChange(v);return v;};
  const clear=()=>{selected=null;moves=[];};
  const select=cell=>{
    if(!active||state.gameOver||!Number.isInteger(cell)||cell<0||cell>=state.board.length)return false;
    if(state.board[cell]?.color!==state.turn){clear();emit();return false;}
    selected=cell;moves=legalMoves4D(state,cell);emit();return true;
  };
  const move=to=>{
    if(!active||selected===null)return false;
    const result=applyDimensionalMove(state,selected,to);if(!result.accepted)return false;
    state=result.state;const q=coords(to);z=q[2];w=q[3];clear();emit();return true;
  };
  const restore=fn=>{if(!active)return false;const result=fn(state);if(!result.changed)return false;
    state=result.state;clear();if(state.lastMove){const q=coords(state.lastMove.to);z=q[2];w=q[3];}emit();return true;};
  return {view,getSnapshot:()=>({state:copy(state),...view()}),select,move,
    activate:value=>{active=!!value;clear();return emit();},
    setSlice:(axis,value)=>{if(!['z','w'].includes(axis)||!Number.isInteger(value)||value<0||value>7)return false;
      if(axis==='z')z=value;else w=value;emit();return true;},
    tap:square=>{if(!active||!/^[a-h][1-8]$/.test(square))return false;
      const cell=key(square.charCodeAt(0)-97,Number(square[1])-1,z,w);
      return selected!==null&&moves.some(m=>m.to===cell)?move(cell):select(cell);},
    newGame:()=>{state=createDimensionalChessState();z=3;w=3;clear();return emit();},
    resign:()=>{if(!active||state.gameOver)return false;state={...state,gameOver:true,winner:state.turn==='w'?'b':'w'};clear();emit();return true;},
    undo:()=>restore(undoDimensionalMove),redo:()=>restore(redoDimensionalMove),
  };
}

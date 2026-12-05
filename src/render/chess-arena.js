/** Arena chess — the 3D board IS the play surface.
 *
 * A real chess game (chess.js rules via src/domains/chess-arena.js) played by
 * tapping standard chess pieces and board squares directly (raycast picking).
 * A local minimax AI (src/domains/chess-ai.js, no network) can take either
 * side; 2-player local is also available. The 2D button grid is gone — what
 * remains of 2D is a compact control chip (mode, AI difficulty, new game,
 * resign), a promotion picker, an accessible text move list, and status.
 *
 * The arena lives inside the ARENA / Game Lab console, which the spatial
 * panel system (centered-surfaces.js) makes draggable in 3D with persisted
 * positions — this module never fights that system: it only fills its host.
 *
 * Projection only: local simulation, no identity authority, no wallet, no
 * ledger, no signing, no settlement.
 */
import * as THREE from 'three';
import {createChessArenaState,applyChessArenaMove,undoChessArenaMove} from '../domains/chess-arena.js?v=20261205-reviewed-ui';
import {chooseAiMove,CHESS_AI_DIFFICULTIES,resolveAiDifficulty} from '../domains/chess-ai.js?v=20261205-reviewed-ui';
import {avatarIdlePose,avatarGlide,AVATAR_MOTION} from '../domains/avatar-motion.js?v=20260918-avatar-chess';
import {AVATAR_FACE_STORAGE_KEY} from '../domains/avatar-style.js?v=20260918-avatar-chess';
import {PERSON_STUDIO_STORAGE_KEY} from '../domains/person-studio.js?v=20260922-cache2';
import {buildArenaHall,createPieceBuilders,readArenaAvatarAppearance,squarePosition,CHESS_ROLE_GLYPHS,isVisibleChessIntersection} from './chess-arena-pieces.js?v=20261205-reviewed-ui';
import {isCompactViewport,resolvePixelRatioCap,shouldRunSecondaryLoop} from './render-perf.js?v=20260922-cache2';
import {mountDimensionalChess,describeDimensionalChess} from './dimensional-chess.js';
import {square4D} from '../domains/chess-4d-session.js';
import {coords} from '../domains/chess-4d.js';

const pieceName={p:'Pawn',n:'Knight',b:'Bishop',r:'Rook',q:'Queen',k:'King'};
const sideName={w:'White',b:'Black'};
const MODES=Object.freeze({
  white:Object.freeze({id:'white',label:'You play White · AI plays Black'}),
  black:Object.freeze({id:'black',label:'You play Black · AI plays White'}),
  local:Object.freeze({id:'local',label:'Two players · local'}),
});
const PROMOTION_ORDER=['q','r','b','n'];

export function mountChessArena({documentRoot=document,host}){
  const wrap=documentRoot.createElement('section');wrap.className='chess-arena-runtime';
  const style=documentRoot.createElement('style');style.textContent=`
.chess-arena-runtime{margin-top:12px;padding:12px;border:1px solid rgba(154,92,255,.45);border-radius:12px;background:linear-gradient(160deg,rgba(8,6,18,.98),rgba(8,14,26,.96));color:#eaf4ff}
.chess-arena-stage{height:440px;position:relative;border-radius:9px;overflow:hidden;background:radial-gradient(ellipse at 50% 125%,#1c1132 0%,#05070c 62%)}
.chess-arena-canvas{width:100%;height:100%;display:block;touch-action:none;cursor:pointer}
.chess-arena-avatar-badge{position:absolute;top:10px;left:10px;max-width:70%;padding:6px 12px;border-radius:999px;border:1px solid rgba(47,232,212,.5);background:rgba(4,10,14,.72);color:#9df2e6;font-size:12px;letter-spacing:.04em;pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.chess-arena-thinking{position:absolute;top:10px;right:10px;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,210,106,.55);background:rgba(20,12,4,.78);color:#ffd26a;font-size:12px;letter-spacing:.06em;pointer-events:none;animation:chess-arena-pulse 1.1s ease-in-out infinite}
.chess-arena-thinking[hidden]{display:none}
@keyframes chess-arena-pulse{0%,100%{opacity:.55}50%{opacity:1}}
.chess-arena-chip{margin-top:10px;padding:10px;border:1px solid rgba(120,170,220,.28);border-radius:10px;background:rgba(10,20,34,.55)}
.chess-arena-status{font-weight:700;color:#ffd58a;min-height:22px;margin:0 0 8px;font-size:13px}
.chess-arena-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.chess-arena-controls label{display:flex;align-items:center;gap:6px;font-size:11px;color:#a9c6da;letter-spacing:.04em}
.chess-arena-controls select{min-height:44px;border-radius:6px;border:1px solid #6589a0;background:#0e2233;color:#eef7ff;font-size:12px;padding:4px 6px;max-width:150px}
.chess-arena-controls button{min-height:44px;padding:8px 12px;border-radius:6px;border:1px solid #6589a0;background:#143246;color:#eef7ff;font-size:12px;cursor:pointer}
.chess-arena-controls button:hover{filter:brightness(1.2)}
.chess-arena-resign{border-color:rgba(255,148,164,.4) !important;background:rgba(148,59,76,.25) !important}
.chess-arena-promotion{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.chess-arena-promotion[hidden]{display:none}
.chess-arena-promotion span{font-size:12px;color:#ffd58a}
.chess-arena-promotion button{min-width:52px;min-height:52px;font-size:26px;border-radius:8px;border:1px solid rgba(255,210,106,.6);background:rgba(30,22,8,.85);color:#ffe9c0;cursor:pointer}
.chess-arena-moves{margin-top:8px;font-size:12px;color:#b9d2e6}
.chess-arena-moves summary{cursor:pointer;color:#8fd8f2;letter-spacing:.05em;font-size:11px}
.chess-arena-movelist{max-height:84px;overflow:auto;margin-top:6px;padding:6px 8px;border:1px solid rgba(120,170,220,.18);border-radius:8px;background:rgba(6,10,18,.5);font-family:ui-monospace,monospace}
.chess-arena-moverow{display:flex;gap:10px;padding:1px 0}
.chess-arena-moverow .n{color:#6f8ba3;min-width:28px}
.chess-arena-help{font-size:11px;color:#a9c6da;margin:8px 0 0}
@media(max-width:700px){.chess-arena-stage{height:300px}.chess-arena-runtime{padding:8px}}`;
  wrap.append(style);

  const stage=documentRoot.createElement('div');stage.className='chess-arena-stage';
  const badge=documentRoot.createElement('div');badge.className='chess-arena-avatar-badge';badge.setAttribute('role','note');stage.append(badge);
  const thinking=documentRoot.createElement('div');thinking.className='chess-arena-thinking';thinking.hidden=true;thinking.textContent='AI thinking…';stage.append(thinking);

  const chip=documentRoot.createElement('div');chip.className='chess-arena-chip';
  const status=documentRoot.createElement('p');status.className='chess-arena-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const controls=documentRoot.createElement('div');controls.className='chess-arena-controls';
  const modeLabel=documentRoot.createElement('label');modeLabel.textContent='Mode ';
  const modeSelect=documentRoot.createElement('select');modeSelect.setAttribute('aria-label','Game mode');
  for(const key of Object.keys(MODES)){const opt=documentRoot.createElement('option');opt.value=key;opt.textContent=MODES[key].label;modeSelect.append(opt);}
  modeLabel.append(modeSelect);
  const diffLabel=documentRoot.createElement('label');diffLabel.textContent='AI ';
  const diffSelect=documentRoot.createElement('select');diffSelect.setAttribute('aria-label','AI difficulty');
  for(const key of Object.keys(CHESS_AI_DIFFICULTIES)){const opt=documentRoot.createElement('option');opt.value=key;opt.textContent=CHESS_AI_DIFFICULTIES[key].label;diffSelect.append(opt);}
  diffLabel.append(diffSelect);
  const newBtn=documentRoot.createElement('button');newBtn.type='button';newBtn.textContent='New game';
  const undoBtn=documentRoot.createElement('button');undoBtn.type='button';undoBtn.textContent='Take back';undoBtn.setAttribute('aria-label','Take back your last turn');
  const resignBtn=documentRoot.createElement('button');resignBtn.type='button';resignBtn.textContent='Resign';resignBtn.className='chess-arena-resign';
  const dimensionLabel=documentRoot.createElement('label');dimensionLabel.textContent='Board ';
  const dimensionSelect=documentRoot.createElement('select');dimensionSelect.setAttribute('aria-label','Chess dimension');
  for(const [id,label] of [['classic','Classic 3D'],['2d','Classic 2D'],['4d','4D · two players']]){const option=documentRoot.createElement('option');option.value=id;option.textContent=label;dimensionSelect.append(option);}
  dimensionLabel.append(dimensionSelect);
  controls.append(dimensionLabel,modeLabel,diffLabel,newBtn,undoBtn,resignBtn);
  const promotion=documentRoot.createElement('div');promotion.className='chess-arena-promotion';promotion.hidden=true;
  const promoLabel=documentRoot.createElement('span');promoLabel.textContent='Promote to:';promotion.append(promoLabel);
  chip.append(status,controls,promotion);

  const movesDetails=documentRoot.createElement('details');movesDetails.className='chess-arena-moves';
  const movesSummary=documentRoot.createElement('summary');movesSummary.textContent='Moves · text record';
  const moveList=documentRoot.createElement('div');moveList.className='chess-arena-movelist';moveList.setAttribute('role','log');moveList.setAttribute('aria-label','Move list');
  movesDetails.append(movesSummary,moveList);

  const help=documentRoot.createElement('p');help.className='chess-arena-help';
  help.textContent='Tap one of your glowing champions on the 3D board, then tap a highlighted square. Drag the arena to orbit; wheel to zoom.';
  wrap.append(stage,chip,movesDetails,help);host.append(wrap);

  // ---- game state ----
  let state=createChessArenaState();
  let dimension='classic',dimensional=null;
  let selected=null;
  let mode='white';
  let difficulty='medium';
  let resigned=null;
  let aiThinking=false;
  let pendingPromotion=null;
  let alive=true;
  let aiGeneration=0; // invalidates stale AI timeouts across newGame()
  let animationGeneration=0; // old glides cannot mutate a rebuilt board
  let activeGlides=0; // concurrent glide animations (castling moves two pieces)
  const gliding=new Set(); // meshes currently traveling; the idle loop leaves them alone
  const reducedMotion=!!(documentRoot.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  const sanLog=[];
  const meshes=new Map(); // square -> piece group

  const humanSide=()=>mode==='white'?'w':mode==='black'?'b':null;
  const aiSide=()=>mode==='white'?'b':mode==='black'?'w':null;
  const inputOpen=()=>alive&&!state.gameOver&&!resigned&&!aiThinking&&activeGlides===0&&!pendingPromotion;
  const pieceAt=(square)=>state.board.flat().find((p)=>p?.square===square)??null;

  /** A stable per-square seed so every champion pulses on its own phase —
   *  the board never moves in lockstep, like a crowd of avatars. */
  function motionSeedFor(square){
    let h=0;const s=String(square);
    for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;
    return ((h>>>0)%1000)/1000;
  }

  /** Give a built piece its share of the avatar motion language: an idle
   *  bob/sway, and its own clone of the side glow-ring material so the pulse
   *  is per-champion, not per-side. */
  function attachMotion(mesh,square){
    mesh.userData.motionSeed=motionSeedFor(square);
    mesh.traverse((child)=>{
      if(child?.userData?.part==='ring'&&!child.userData.ringMatOwned){
        child.material=child.material.clone();
        child.userData.ringMatOwned=true;
        mesh.userData.motionRing=child;
        mesh.userData.motionRingBase=child.material.emissiveIntensity;
      }
    });
  }

  // ---- three.js scene ----
  let appearance=readArenaAvatarAppearance({storage:globalThis.localStorage??null});
  let builders=createPieceBuilders(THREE,appearance);
  // Mobile perf: compact viewports get no MSAA and a pixelRatio of 1, which
  // cuts the fill-rate/transparent-overdraw cost on phone GPUs. Desktop is
  // untouched (antialias on, cap 1.5).
  const viewportWidth=documentRoot.defaultView?.innerWidth??globalThis.innerWidth??0;
  const dpr=typeof devicePixelRatio==='number'?devicePixelRatio:1;
  const renderer=new THREE.WebGLRenderer({antialias:!isCompactViewport(viewportWidth),alpha:true});
  renderer.setPixelRatio(resolvePixelRatioCap(dpr,viewportWidth));renderer.domElement.className='chess-arena-canvas';stage.append(renderer.domElement);
  const scene=new THREE.Scene();scene.fog=new THREE.Fog(0x05070c,20,46);
  scene.add(new THREE.HemisphereLight(0x8fa8ff,0x140a20,1.15));
  const key=new THREE.DirectionalLight(0xffd9a0,2.6);key.position.set(5,9,6);scene.add(key);
  const rimViolet=new THREE.PointLight(0x8b46ff,70,34,1.8);rimViolet.position.set(-8,5.5,-7);scene.add(rimViolet);
  const rimTeal=new THREE.PointLight(0x2fe8d4,45,32,1.8);rimTeal.position.set(8,4.5,-6);scene.add(rimTeal);
  const camera=new THREE.PerspectiveCamera(38,1,.1,120);camera.position.set(0,10,9);camera.lookAt(0,0,0);
  const world=new THREE.Group();scene.add(world);
  const hall=buildArenaHall(THREE);world.add(hall.group);
  const pieces=new THREE.Group();world.add(pieces);
  const raycaster=new THREE.Raycaster();
  const pointerNDC=new THREE.Vector2();

  function describeBadge(){
    badge.textContent='Standard chess pieces';
    badge.title='Classic king, queen, rook, bishop, knight, and pawn set.';
  }

  /** Dispose per-piece sprite resources and per-champion ring-material clones.
   *  Shared ring geometry and the foundry's side materials survive. */
  function releasePiece(group){
    group.traverse((child)=>{
      if(child.isSprite){
        try{child.material.map?.dispose?.();}catch{/* already released */}
        try{child.material.dispose?.();}catch{/* already released */}
      }
      if(child?.userData?.ringMatOwned){
        try{child.material.dispose?.();}catch{/* already released */}
        child.userData.ringMatOwned=false;
      }
    });
  }

  function buildAllPieces(){
    for(const group of [...pieces.children]){pieces.remove(group);releasePiece(group);}
    meshes.clear();
    const dimensionalView=dimension==='4d'?dimensional.view():null;
    const visiblePieces=dimensionalView?dimensionalView.pieces.map(p=>({...p,square:square4D([p.x,p.y])})):state.board.flat();
    for(const piece of visiblePieces){
      if(!piece)continue;
      const mesh=builders.buildPiece(piece.type,piece.color);
      const [x,y,z]=squarePosition(piece.square);
      mesh.position.set(x,y,z);
      mesh.userData.square=piece.square;
      mesh.userData.baseY=y;
      attachMotion(mesh,piece.square);
      if(dimension==='4d'){mesh.userData.dimensionalKey=piece.key;mesh.userData.lifted=dimensionalView.selected===piece.key;}
      pieces.add(mesh);
      meshes.set(piece.square,mesh);
    }
  }

  function refreshStatus(){
    if(dimension==='4d'&&dimensional){const v=dimensional.view();status.textContent=describeDimensionalChess(v);badge.textContent=`4D chess · active Z${v.z} W${v.w} slice`;undoBtn.disabled=!v.canUndo;resignBtn.disabled=v.gameOver;return;}
    const turnName=sideName[state.turn];
    let text;
    if(resigned){
      text=`${sideName[resigned]} resigned · ${sideName[resigned==='w'?'b':'w']} wins`;
    }else if(state.gameOver){
      text=state.checkmate?`CHECKMATE · ${state.turn==='w'?'Black':'White'} wins`:`DRAW · ${state.drawReason ?? 'match complete'}`;
    }else{
      text=`${state.check?'CHECK · ':''}${turnName} to move`;
      if(sanLog.length)text+=` · ${sanLog[sanLog.length-1]}`;
    }
    if(aiThinking)text+=' · AI thinking…';
    status.textContent=text;
    undoBtn.disabled=!state.history.some(move=>mode==='local'||move.color===humanSide());
    resignBtn.disabled=state.gameOver||!!resigned||aiThinking;
    diffSelect.disabled=mode==='local';
    describeBadge();
  }

  function renderMoveList(){
    moveList.replaceChildren();
    const log=dimension==='4d'?dimensional.view().history.map(move=>move.san):sanLog;
    for(let i=0;i<log.length;i+=2){
      const row=documentRoot.createElement('div');row.className='chess-arena-moverow';
      const n=documentRoot.createElement('span');n.className='n';n.textContent=`${i/2+1}.`;
      const w=documentRoot.createElement('span');w.textContent=log[i];
      const b=documentRoot.createElement('span');b.textContent=log[i+1]??'';
      row.append(n,w,b);moveList.append(row);
    }
    moveList.scrollTop=moveList.scrollHeight;
  }

  /** Selection lift is a flag now: the motion loop composes it with the idle
   *  bob every frame, so a selected champion keeps breathing while raised. */
  function lift(mesh,on){
    if(!mesh)return;
    mesh.userData.lifted=!!on;
  }

  function clearSelection(){
    if(selected){lift(meshes.get(selected),false);selected=null;}
    hall.markers.hide();
  }

  function select(square){
    clearSelection();
    selected=square;
    lift(meshes.get(square),true);
    const targets=state.legalMoves.filter((m)=>m.from===square).map((m)=>m.to);
    if(targets.length)hall.markers.show(targets);else hall.markers.hide();
  }

  /** Glide a champion across the board in the avatar's movement language:
   *  eased travel with a soft lift, turning into the move. Captures take the
   *  higher arc — the drama stays, statue-hopping goes. */
  function animateGlide(mesh,fromSquare,toSquare,{arc=AVATAR_MOTION.moveArc}={},onDone){
    const [fx,,fz]=squarePosition(fromSquare);
    const [tx,,tz]=squarePosition(toSquare);
    const baseY=mesh.userData.baseY??0.06;
    const from=[fx,baseY,fz];
    const to=[tx,baseY,tz];
    if(reducedMotion){mesh.position.set(...to);onDone?.();return;}
    const start=performance.now();
    const generation=animationGeneration;
    const duration=AVATAR_MOTION.moveDurationMs;
    const seed=mesh.userData.motionSeed??0;
    activeGlides++;
    gliding.add(mesh);
    const tick=(now)=>{
      if(!alive||generation!==animationGeneration)return;
      const t=Math.min(1,(now-start)/duration);
      const p=avatarGlide({from,to,t,arc});
      mesh.position.set(p.x,p.y,p.z);
      const pose=avatarIdlePose({time:now/1000,seed,reducedMotion});
      mesh.rotation.y=pose.swayY+Math.sin(t*Math.PI)*0.9;
      if(t<1){requestAnimationFrame(tick);return;}
      mesh.position.set(to[0],to[1],to[2]);
      gliding.delete(mesh);
      activeGlides=Math.max(0,activeGlides-1);
      onDone?.();
    };
    requestAnimationFrame(tick);
  }

  function shrinkOut(group,onDone){
    if(reducedMotion){onDone?.();return;}
    const start=performance.now();
    const generation=animationGeneration;
    const tick=(now)=>{
      if(!alive||generation!==animationGeneration)return;
      const t=Math.min(1,(now-start)/260);
      group.scale.setScalar(Math.max(0.001,1-t));
      if(t<1){requestAnimationFrame(tick);return;}
      onDone?.();
    };
    requestAnimationFrame(tick);
  }

  function afterMove(){
    refreshStatus();
    maybeAiMove();
  }

  /** Apply a move to both the rules state and the 3D scene. Handles captures
   *  (including en passant), castling's rook slide, and promotion swaps. */
  function doMove(from,to,promotion='q'){
    const moving=pieceAt(from);
    if(!moving||!alive)return false;
    const targetPiece=pieceAt(to);
    const isEnPassant=moving.type==='p'&&!targetPiece&&from[0]!==to[0];
    const capturedSquare=isEnPassant?to[0]+from[1]:to;
    const isCastle=moving.type==='k'&&Math.abs(from.charCodeAt(0)-to.charCodeAt(0))===2;
    const result=applyChessArenaMove(state,from,to,promotion);
    if(!result.accepted){refreshStatus();status.textContent=result.reason;return false;}
    clearSelection();
    const movingMesh=meshes.get(from);
    const wasCapture=meshes.has(capturedSquare)&&capturedSquare!==from;
    if(wasCapture){
      const victim=meshes.get(capturedSquare);
      meshes.delete(capturedSquare);
      shrinkOut(victim,()=>{pieces.remove(victim);releasePiece(victim);});
    }
    state=result.state;
    sanLog.push(result.move.san);
    renderMoveList();
    let mesh=movingMesh??null;
    meshes.delete(from);
    const landed=pieceAt(to);
    if(mesh&&landed&&landed.type!==moving.type){
      // Promotion: the pawn figure becomes the chosen piece.
      pieces.remove(mesh);releasePiece(mesh);
      mesh=builders.buildPiece(landed.type,landed.color);
      const [x,y,z]=squarePosition(from);
      mesh.position.set(x,y,z);
      mesh.userData.baseY=y;
      attachMotion(mesh,to);
      pieces.add(mesh);
    }
    if(mesh){
      mesh.userData.square=to;
      mesh.userData.baseY=0.06;
      mesh.userData.motionSeed=motionSeedFor(to);
      meshes.set(to,mesh);
      const glideArc=wasCapture?AVATAR_MOTION.captureArc:AVATAR_MOTION.moveArc;
      animateGlide(mesh,from,to,{arc:glideArc},afterMove);
    }
    if(isCastle){
      const rank=from[1];
      const kingside=to[0]>from[0];
      const rookFrom=(kingside?'h':'a')+rank;
      const rookTo=(kingside?'f':'d')+rank;
      const rookMesh=meshes.get(rookFrom);
      if(rookMesh){
        meshes.delete(rookFrom);
        rookMesh.userData.square=rookTo;
        rookMesh.userData.motionSeed=motionSeedFor(rookTo);
        meshes.set(rookTo,rookMesh);
        animateGlide(rookMesh,rookFrom,rookTo,{},null);
      }
    }
    if(!mesh)afterMove();
    refreshStatus();
    if(reducedMotion)draw();
    return true;
  }

  function maybeAiMove(){
    const ai=aiSide();
    if(dimension==='4d'||!ai||aiThinking||resigned||state.gameOver||!alive)return;
    if(state.turn!==ai)return;
    aiThinking=true;thinking.hidden=false;refreshStatus();
    const generation=++aiGeneration;
    setTimeout(()=>{
      if(!alive||generation!==aiGeneration)return; // a newer game started
      let pick=null;
      try{pick=chooseAiMove(state,{difficulty});}catch{pick=null;}
      aiThinking=false;thinking.hidden=true;
      if(pick)doMove(pick.from,pick.to,pick.promotion??'q');
      else refreshStatus();
    },420);
  }

  function hidePromotionPicker(){
    pendingPromotion=null;
    promotion.hidden=true;
    promotion.querySelectorAll('button[data-promotion]').forEach((b)=>b.remove());
  }

  function showPromotionPicker(options){
    promotion.hidden=false;
    promotion.querySelectorAll('button[data-promotion]').forEach((b)=>b.remove());
    const side=state.turn;
    for(const type of PROMOTION_ORDER){
      const option=options.find((m)=>m.promotion===type);
      if(!option)continue;
      const button=documentRoot.createElement('button');
      button.type='button';
      button.dataset.promotion=type;
      button.textContent=CHESS_ROLE_GLYPHS[type];
      button.style.color=side==='w'?'#ffe9c0':'#d9c2ff';
      button.setAttribute('aria-label',`Promote to ${pieceName[type]}`);
      button.addEventListener('click',()=>{
        const pending=pendingPromotion;
        hidePromotionPicker();
        if(pending)doMove(pending.from,pending.to,option.promotion);
      });
      promotion.append(button);
    }
  }

  function attemptMove(from,to){
    const options=state.legalMoves.filter((m)=>m.from===from&&m.to===to);
    if(!options.length){clearSelection();return;}
    const promotions=options.filter((m)=>m.promotion);
    if(promotions.length>1){
      pendingPromotion={from,to,options:promotions};
      showPromotionPicker(promotions);
      return;
    }
    doMove(from,to,options[0].promotion??'q');
  }

  function squareFromPoint(clientX,clientY){
    const rect=renderer.domElement.getBoundingClientRect();
    if(!rect.width||!rect.height)return null;
    pointerNDC.set(((clientX-rect.left)/rect.width)*2-1,-((clientY-rect.top)/rect.height)*2+1);
    raycaster.setFromCamera(pointerNDC,camera);
    const hits=raycaster.intersectObjects([pieces,hall.group],true);
    for(const hit of hits){
      if(!isVisibleChessIntersection(hit))continue;
      let object=hit.object;
      while(object){
        if(object.userData&&typeof object.userData.square==='string')return object.userData.square;
        object=object.parent;
      }
    }
    return null;
  }

  function handleBoardTap(clientX,clientY){
    if(dimension==='4d'){if(alive)dimensional.tap(squareFromPoint(clientX,clientY));return;}
    if(!inputOpen())return;
    const square=squareFromPoint(clientX,clientY);
    if(!square){clearSelection();return;}
    if(selected){
      const targets=state.legalMoves.filter((m)=>m.from===selected);
      if(targets.some((m)=>m.to===square)){attemptMove(selected,square);return;}
    }
    const piece=pieceAt(square);
    const human=humanSide();
    const playable=piece&&piece.color===state.turn&&(mode==='local'||piece.color===human);
    if(playable)select(square);
    else clearSelection();
  }

  function newGame(){
    if(dimension==='4d'){dimensional.newGame();return;}
    aiGeneration++; // strand any in-flight AI timeout from the old game
    animationGeneration++;
    hidePromotionPicker();
    clearSelection();
    resigned=null;selected=null;aiThinking=false;activeGlides=0;gliding.clear();
    thinking.hidden=true;
    sanLog.length=0;renderMoveList();
    state=createChessArenaState();
    buildAllPieces();
    refreshStatus();
    draw();
    maybeAiMove();
  }

  function takeBack(){
    if(undoBtn.disabled||!alive)return false;
    if(dimension==='4d')return dimensional.undo();
    aiGeneration++;animationGeneration++;
    hidePromotionPicker();clearSelection();
    aiThinking=false;thinking.hidden=true;resigned=null;activeGlides=0;gliding.clear();
    state=undoChessArenaMove(state);
    const human=humanSide();
    if(human&&state.turn!==human&&state.history.length)state=undoChessArenaMove(state);
    sanLog.splice(0,sanLog.length,...state.history.map(move=>move.san));
    buildAllPieces();renderMoveList();refreshStatus();draw();maybeAiMove();
    return true;
  }

  modeSelect.value=mode;
  diffSelect.value=difficulty;
  modeSelect.addEventListener('change',()=>{mode=MODES[modeSelect.value]?modeSelect.value:'white';newGame();});
  diffSelect.addEventListener('change',()=>{difficulty=resolveAiDifficulty(diffSelect.value).id;refreshStatus();});
  newBtn.addEventListener('click',newGame);
  undoBtn.addEventListener('click',takeBack);
  resignBtn.addEventListener('click',()=>{
    if(dimension==='4d'){dimensional.resign();return;}
    if(state.gameOver||resigned||aiThinking||!alive)return;
    resigned=mode==='local'?state.turn:humanSide();
    clearSelection();
    refreshStatus();
  });

  const view=documentRoot.defaultView??null;
  function getSnapshot(){return {state,selected,appearance,mode,difficulty,resigned,aiThinking,sanLog:[...sanLog],dimension,dimensional:dimensional?.getSnapshot()??null};}
  // Public appearance refresh is declared before the API object is returned.
  function refreshAppearance(){
    if(!alive)return getSnapshot();
    animationGeneration++;activeGlides=0;gliding.clear();
    const next=readArenaAvatarAppearance({storage:globalThis.localStorage??null});
    builders.dispose();
    builders=createPieceBuilders(THREE,next);
    appearance=next;
    buildAllPieces();
    refreshStatus();
    draw();
    maybeAiMove();
    return getSnapshot();
  }
  const onStorage=(event)=>{
    if(!event||event.key===null||event.key===PERSON_STUDIO_STORAGE_KEY||event.key===AVATAR_FACE_STORAGE_KEY)refreshAppearance();
  };
  view?.addEventListener?.('storage',onStorage);
  const onAvatarFaceChanged=()=>{refreshAppearance();};
  documentRoot.addEventListener?.('person-studio:avatar-changed',onAvatarFaceChanged);

  // Orbit on drag, board tap on tap: a press that barely moves is a move.
  // A spherical view keeps both pawn ranks visible and pitch consistent at zoom.
  let yaw=0,pitch=1.0,dist=14,drag=null,downInfo=null;
  const canvas=renderer.domElement;
  canvas.addEventListener('pointerdown',(e)=>{
    downInfo={x:e.clientX,y:e.clientY,t:performance.now(),moved:false};
    drag={x:e.clientX,y:e.clientY};
    try{canvas.setPointerCapture(e.pointerId);}catch{/* ignore */}
  });
  canvas.addEventListener('pointermove',(e)=>{
    if(!drag||!downInfo)return;
    if(Math.abs(e.clientX-downInfo.x)+Math.abs(e.clientY-downInfo.y)>7)downInfo.moved=true;
    yaw+=(e.clientX-drag.x)*0.008;
    pitch=Math.max(.32,Math.min(1.45,pitch+(e.clientY-drag.y)*0.006));
    drag={x:e.clientX,y:e.clientY};
    draw();
  });
  const endPointer=(e)=>{
    const info=downInfo;
    drag=null;downInfo=null;
    if(info&&!info.moved&&performance.now()-info.t<800){handleBoardTap(e.clientX,e.clientY);draw();}
  };
  canvas.addEventListener('pointerup',endPointer);
  canvas.addEventListener('pointercancel',()=>{drag=null;downInfo=null;});
  canvas.addEventListener('wheel',(e)=>{e.preventDefault();dist=Math.max(8,Math.min(32,dist+e.deltaY*0.01));draw();},{passive:false});

  const draw=()=>{
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    const current=renderer.getSize(new THREE.Vector2());
    if(current.x!==w||current.y!==h)renderer.setSize(w,h,false);
    camera.aspect=w/h;
    camera.position.set(Math.sin(yaw)*Math.cos(pitch)*dist,Math.sin(pitch)*dist+.6,Math.cos(yaw)*Math.cos(pitch)*dist);
    if(dimension==='2d')camera.position.set(0,18,.01);
    camera.lookAt(0,0.6,0);
    camera.updateProjectionMatrix();
    renderer.render(scene,camera);
  };
  const ro=new ResizeObserver(draw);ro.observe(stage);

  /** Continuous idle loop: every champion breathes the avatar motion language
   *  — bob, sway-turn, glow-ring pulse — while the camera orbits or glides run.
   *  Frozen when the OS asks for reduced motion. Paused while the stage is
   *  hidden/detached or the tab is in the background (mobile perf): the
   *  IntersectionObserver + visibilitychange handlers below restart it. */
  let motionRaf=0;
  function motionHostVisible(){
    return shouldRunSecondaryLoop({
      alive,
      connected:stage.isConnected===true,
      offsetVisible:stage.offsetParent!==null,
      documentHidden:!!view?.document?.hidden,
    });
  }
  function startMotionLoop(){
    if(motionRaf||reducedMotion)return;
    const tick=(now)=>{
      // A hidden/detached host or background tab stops the loop entirely;
      // resumeMotionLoop() restarts it when the stage is visible again.
      if(!alive||!motionHostVisible()){motionRaf=0;return;}
      const time=now/1000;
      for(const [,mesh] of meshes){
        if(gliding.has(mesh))continue; // glide writes the pose itself
        const pose=avatarIdlePose({time,seed:mesh.userData.motionSeed??0});
        const baseY=mesh.userData.baseY??0.06;
        const liftY=mesh.userData.lifted?0.22:0;
        mesh.position.y=baseY+pose.bobY+liftY;
        mesh.rotation.y=pose.swayY;
        const ring=mesh.userData.motionRing;
        if(ring)ring.material.emissiveIntensity=(mesh.userData.motionRingBase??1.2)*(0.85+0.3*pose.glow);
      }
      draw();
      motionRaf=requestAnimationFrame(tick);
    };
    motionRaf=requestAnimationFrame(tick);
  }
  function stopMotionLoop(){
    if(motionRaf){cancelAnimationFrame(motionRaf);motionRaf=0;}
  }
  function resumeMotionLoop(){
    if(!reducedMotion&&alive&&!motionRaf&&motionHostVisible())startMotionLoop();
  }
  const onMotionVisibilityChange=()=>{if(view?.document?.hidden)stopMotionLoop();else resumeMotionLoop();};
  view?.addEventListener?.('visibilitychange',onMotionVisibilityChange);
  let motionVisibilityObserver=null;
  if(typeof IntersectionObserver!=='undefined'){
    try{
      motionVisibilityObserver=new IntersectionObserver((entries)=>{
        for(const entry of entries){if(entry.isIntersecting)resumeMotionLoop();else stopMotionLoop();}
      });
      motionVisibilityObserver.observe(stage);
    }catch{motionVisibilityObserver=null;}
  }

  dimensional=mountDimensionalChess({documentRoot,host:chip,onChange:snapshot=>{
    if(dimension!=='4d')return;
    buildAllPieces();refreshStatus();renderMoveList();
    hall.markers.show(snapshot.moves.filter(move=>{const q=coords(move.to);return q[2]===snapshot.z&&q[3]===snapshot.w;}).map(move=>square4D(coords(move.to))));
    draw();
  }});
  function setDimension(next){
    if(!['classic','2d','4d'].includes(next)||!alive)return false;
    if(activeGlides){dimensionSelect.value=dimension;return false;}
    aiGeneration++;aiThinking=false;thinking.hidden=true;hidePromotionPicker();clearSelection();
    animationGeneration++;
    dimension=next;dimensionSelect.value=next;modeSelect.disabled=next==='4d';diffSelect.disabled=next==='4d';
    dimensional.activate(next==='4d');
    if(next!=='4d'){buildAllPieces();refreshStatus();renderMoveList();draw();maybeAiMove();}
    return true;
  }
  dimensionSelect.addEventListener('change',()=>setDimension(dimensionSelect.value));
  buildAllPieces();
  refreshStatus();
  draw();
  startMotionLoop();
  maybeAiMove(); // AI opens when it plays White

  return {
    setDimension,
    getSnapshot,
    projectSquare:(square,height=.6)=>{
      draw();camera.updateMatrixWorld();
      const [x,y,z]=squarePosition(square);
      const point=new THREE.Vector3(x,y+height,z).project(camera);
      return {x:(point.x+1)/2,y:(1-point.y)/2,visible:point.z>-1&&point.z<1};
    },
    refreshAppearance,
    destroy:()=>{
      alive=false;
      stopMotionLoop();
      ro.disconnect();
      view?.removeEventListener?.('storage',onStorage);
      documentRoot.removeEventListener?.('person-studio:avatar-changed',onAvatarFaceChanged);
      view?.removeEventListener?.('visibilitychange',onMotionVisibilityChange);
      motionVisibilityObserver?.disconnect?.();motionVisibilityObserver=null;
      dimensional?.destroy();
      hall.dispose();
      for(const group of [...pieces.children]){pieces.remove(group);releasePiece(group);}
      meshes.clear();
      builders.dispose();
      renderer.dispose();
      wrap.remove();
    },
  };
}

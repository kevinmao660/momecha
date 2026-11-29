// Mech skeleton: poses are joint rotations (degrees, as changes from the rest pose); bone lengths belong to the rig.
// Forward kinematics turns a pose into joint positions and bone rotations; inverse kinematics solves limb angles to
// reach a point. Shared by the game, the pose editor and the viewer. The editor also "bakes" each pose into the kit's
// position format (art/mechkit/kit3.py build_ac), so the sprite renderer never needs its own FK.
//
// Conventions (mech space: y up, mech faces +z, x points to its left; side s = -1 right, +1 left):
//   ball joints (hips, shoulders): R = Ry(turn*s) * Rz(spread*s) * Rx(-swing): swing forward +, spread/raise outward +, turn outward +
//   hinges (knee, hock, elbow): rotate the child bone about the rest hinge axis; + folds the joint further
//   feet stay level with the ground: foot yaw = hip turn + foot turn, foot pitch is toes-up +
//   wrist: bend / turn about the forearm frame's side and forward axes (kit2.frame_at), as the kit does it
import * as THREE from 'three';
const D=Math.PI/180,V=(x,y,z)=>new THREE.Vector3(x,y,z),Va=a=>V(a[0],a[1],a[2]),arr=v=>[r3(v.x),r3(v.y),r3(v.z)],r3=x=>Math.round(x*1000)/1000;
const M4=()=>new THREE.Matrix4(),RX=a=>M4().makeRotationX(a*D),RY=a=>M4().makeRotationY(a*D),RZ=a=>M4().makeRotationZ(a*D);
const RA=(axis,a)=>M4().makeRotationAxis(axis.clone().normalize(),a*D);
const apply=(m,v)=>v.clone().applyMatrix4(m);
export const SIDES={R:-1,L:1};
export const LENGTHS=['thigh','shin','meta','upperArm','forearm'];
export const TOE_BASE=[-24,0,24];
// joint limits, in degrees as changes from rest
export const LIMITS={height:[16,34],yaw:[-90,90],waist:[[-30,90],[-60,60],[-30,30]],neck:[[-70,70],[-40,40]],
  hip:[[-100,90],[-35,60],[-60,60]],knee:[-45,80],hock:[-45,80],foot:[[-50,50],[-70,70]],toe:[[-45,45],[-60,90]],
  shoulder:[[-120,170],[-40,120],[-90,90]],elbow:[-45,110],wrist:[[-120,120],[-120,120]]};
export function restAngles(height=27,yaw=0){
  const leg=()=>({hip:[0,0,0],knee:0,hock:0,foot:[0,0],toes:[[0,0],[0,0],[0,0]]}),arm=()=>({shoulder:[0,0,0],elbow:0,wrist:[0,0]});
  return{height,yaw,waist:[0,0,0],neck:[0,0],legs:{R:leg(),L:leg()},arms:{R:arm(),L:arm()}}}
// Euler decomposition for R = Ry(a) Rz(b) Rx(c), returned in degrees
function eulerYZX(m){const e=m.elements,r=(i,j)=>e[j*4+i];
  return[Math.atan2(-r(2,0),r(0,0))/D,Math.asin(Math.max(-1,Math.min(1,r(1,0))))/D,Math.atan2(-r(1,2),r(1,1))/D]}
export const ballRot=(ang,s)=>RY(ang[2]*s).multiply(RZ(ang[1]*s)).multiply(RX(-ang[0]));
const ball=ballRot;
export function fromEuler(R,s){const[a,b,c]=eulerYZX(R);return[-c,b*s,a*s]}          // -> [swing, spread, turn]
function basis(u,aux){const e1=u.clone().normalize(),e2=aux.clone().addScaledVector(e1,-aux.dot(e1)).normalize();return M4().makeBasis(e1,e2,new THREE.Vector3().crossVectors(e1,e2))}
export function frameAt(a,b){const u=b.clone().sub(a).normalize(),s=new THREE.Vector3().crossVectors(Math.abs(u.y)<.9?V(0,1,0):V(0,0,1),u).normalize();return[u,s,new THREE.Vector3().crossVectors(u,s)]}   // kit2.frame_at
const angleBetween=(a,b)=>Math.acos(Math.max(-1,Math.min(1,a.clone().normalize().dot(b.clone().normalize()))))/D;
// hinge: find the fold angle k so that |a + R(axis,k) l| = d, nearest to k0 (analytic: t.R(k)l = A cos k + B sin k + C)
function solveHinge(a,l,axis,d,k0){const n=axis.clone().normalize(),lp=n.clone().multiplyScalar(l.dot(n)),lq=l.clone().sub(lp);
  const C=a.dot(lp),A=a.dot(lq),B=a.dot(new THREE.Vector3().crossVectors(n,lq)),rhs=(d*d-a.lengthSq()-l.lengthSq())/2,R0=Math.hypot(A,B);
  const c=Math.max(-1,Math.min(1,(rhs-C)/R0)),phi=Math.atan2(B,A),k1=(phi+Math.acos(c))/D,k2=(phi-Math.acos(c))/D,wrap=x=>((x-k0)%360+540)%360-180+k0;
  const w1=wrap(k1),w2=wrap(k2);return Math.abs(w1-k0)<Math.abs(w2-k0)?w1:w2}

// the old position-format joint placement (kit3 before explicit joints), only for converting old poses
function legacyJoints(P){const hy=P.hipY,out={legs:{},arms:{}};
    for(const[k,s]of Object.entries(SIDES)){const leg=s<0?P.near:P.far,hip=V((P.hipW??7)*s,hy,leg.hipZ??0),bl=Va(leg.ball),fa=(leg.footYaw??0)*D,fwd=V(Math.sin(fa),0,Math.cos(fa));
      const ko=V(s*.8,-hy*.3,0).addScaledVector(fwd,9).applyMatrix4(RX(-(leg.thighSwing||0)));
      out.legs[k]={hip,knee:hip.clone().add(ko),hock:V(bl.x,hy*.46,bl.z).addScaledVector(fwd,-7),ball:bl}}
    for(const[k,s]of Object.entries(SIDES)){const arm=s<0?P.armN:P.armF,sh=V(11.5*s,hy+14,0);
      out.arms[k]={sh,el:sh.clone().add(Va(arm.elbow)),ha:sh.clone().add(Va(arm.hand))}}
    return out}
// The skeleton's bind pose is symmetric (legs straight down under the hips, feet forward, arms hanging relaxed), so
// angles mean the same on both sides: equal angles give mirror images and zero is neutral. The meshes are exported in
// the spec's own stance (refPose); the rig works out that stance's angles (exportAngles) so pieces can be moved from it.
export function createRig(refPose,lengths={}){
  const hy0=refPose.hipY,hipW=refPose.hipW??7,mir=v=>[-v[0],v[1],v[2]],free=refPose.armF;
  const bind={near:{ball:[-(hipW+3),1.2,1.5],footYaw:0},far:{ball:[hipW+3,1.2,1.5],footYaw:0},
    armN:{elbow:mir(free.elbow),hand:mir(free.hand)},armF:{elbow:free.elbow.slice(),hand:free.hand.slice()}};
  {// both arms get the same segment lengths: the average of the two arms as exported
   const len=v=>Math.hypot(...v),sub=(a,b)=>a.map((x,i)=>x-b[i]),N=refPose.armN;
   const Lu=(len(N.elbow)+len(free.elbow))/2,Lf=(len(sub(N.hand,N.elbow))+len(sub(free.hand,free.elbow)))/2;
   for(const a of[bind.armN,bind.armF]){const u=a.elbow.map(x=>x*Lu/len(a.elbow)),f=sub(a.hand,a.elbow);a.elbow=u;a.hand=u.map((x,i)=>x+f[i]*Lf/len(f))}}
  const rest={hy:hy0,hipW,legs:{},arms:{}};
  // leg segment lengths come from the designed stance too (average of both legs), so it reproduces exactly
  const LEN0=(()=>{const J=legacyJoints({...refPose,hipW}).legs,l=(a,b)=>a.distanceTo(b),avg=f=>(f(J.R)+f(J.L))/2;
    return{t:avg(j=>l(j.knee,j.hip)),s:avg(j=>l(j.hock,j.knee)),m:avg(j=>l(j.ball,j.hock))}})();
  for(const[k,s]of Object.entries(SIDES)){
    const leg=s<0?bind.near:bind.far,hip=V(hipW*s,hy0,leg.hipZ??0),bl=Va(leg.ball),fa=(leg.footYaw??0)*D,fwd=V(Math.sin(fa),0,Math.cos(fa));
    const knee=hip.clone().add(V(s*.8,-hy0*.3,0)).addScaledVector(fwd,9),hock=V(bl.x,hy0*.46,bl.z).addScaledVector(fwd,-7);   // kit3.legac_rj
    const t0=knee.clone().sub(hip).setLength(LEN0.t),s0=hock.clone().sub(knee).setLength(LEN0.s),m0=bl.clone().sub(hock).setLength(LEN0.m);
    knee.copy(hip).add(t0);hock.copy(knee).add(s0);bl.copy(hock).add(m0);   // keep the stored rest joints consistent with the lengths
    rest.legs[k]={hip,knee,hock,ball:bl,fwd,footYaw:leg.footYaw??0,t0,s0,m0,ak:new THREE.Vector3().crossVectors(t0,s0).normalize(),ah:new THREE.Vector3().crossVectors(s0,m0).normalize()};
    const arm=s<0?bind.armN:bind.armF,sh=V(11.5*s,hy0+14,0),el=sh.clone().add(Va(arm.elbow)),ha=sh.clone().add(Va(arm.hand));
    const u0=el.clone().sub(sh),f0=ha.clone().sub(el);
    rest.arms[k]={sh,el,ha,u0,f0,ae:new THREE.Vector3().crossVectors(u0,f0).normalize(),aim:null};
  }
  const L=k=>lengths[k]??1;
  // ---- forward kinematics ----
  function fk(A){
    const J={hy:A.height,legs:{},arms:{}},dy=A.height-hy0;
    for(const[k,s]of Object.entries(SIDES)){
      const r=rest.legs[k],a=A.legs[k],hip=V(hipW*s,A.height,r.hip.z);
      const Rh=ball(a.hip,s),Rk=Rh.clone().multiply(RA(r.ak,a.knee)),Rhk=Rk.clone().multiply(RA(r.ah,a.hock));
      const knee=hip.clone().add(apply(Rh,r.t0.clone().multiplyScalar(L('thigh'))));
      const hock=knee.clone().add(apply(Rk,r.s0.clone().multiplyScalar(L('shin'))));
      const bl=hock.clone().add(apply(Rhk,r.m0.clone().multiplyScalar(L('meta'))));
      const footYaw=r.footYaw+(a.hip[2]+a.foot[1])*s,side0=new THREE.Vector3().crossVectors(V(0,1,0),r.fwd);
      const Rf=RY((a.hip[2]+a.foot[1])*s).multiply(RA(side0,-a.foot[0]));
      J.legs[k]={hip,knee,hock,ball:bl,Rh,Rk,Rhk,Rf,footYaw,legFwd:apply(Rh,r.fwd),fwd:apply(Rf,r.fwd)};
    }
    for(const[k,s]of Object.entries(SIDES)){
      const r=rest.arms[k],a=A.arms[k],sh=r.sh.clone().setY(r.sh.y+dy);
      const Rs=ball(a.shoulder,s),Re=Rs.clone().multiply(RA(r.ae,a.elbow));
      const el=sh.clone().add(apply(Rs,r.u0.clone().multiplyScalar(L('upperArm'))));
      const ha=el.clone().add(apply(Re,r.f0.clone().multiplyScalar(L('forearm'))));
      // the hand follows the forearm's frame (as the kit builds it), then the wrist turns it about the hand
      const [u,sv,f]=frameAt(el,ha),[u0,s0,f0]=frameAt(r.el,r.ha);
      const Rfa=M4().makeBasis(u,sv,f).multiply(M4().makeBasis(u0,s0,f0).transpose());
      const Rw=RA(sv,a.wrist[0]).multiply(RA(f,a.wrist[1]));
      const Rhand=Rw.clone().multiply(Rfa);
      J.arms[k]={sh,el,ha,Rs,Re,Rfa,Rhand,aim:r.aim?apply(Rhand,r.aim).normalize():null};
    }
    return J}
  // ---- inverse kinematics: limb angles to put a foot (mech space) or hand (torso space) at a target ----
  // keeps the hock (legs) and the current bend plane (pole = where the knee / elbow points now); returns new angles
  function solveLeg(A,k,target){const s=SIDES[k],r=rest.legs[k],a=A.legs[k],J=fk(A).legs[k];
    const t0=r.t0.clone().multiplyScalar(L('thigh')),lower=r.s0.clone().multiplyScalar(L('shin')).add(apply(RA(r.ah,a.hock),r.m0.clone().multiplyScalar(L('meta'))));
    const hip=J.hip,reach=t0.length()+lower.length(),dmin=Math.abs(t0.length()-lower.length())+.05;
    const v=target.clone().sub(hip),d=Math.max(dmin,Math.min(reach-.05,v.length()));
    const knee=solveHinge(t0,lower,r.ak,d,a.knee),v0=t0.clone().add(apply(RA(r.ak,knee),lower));
    const pole=J.knee.clone().sub(hip),Rh=basis(v,pole).multiply(basis(v0,t0).transpose());
    return{...a,hip:fromEuler(Rh,s),knee}}
  function solveArm(A,k,target){const s=SIDES[k],r=rest.arms[k],a=A.arms[k],J=fk(A).arms[k];
    const u0=r.u0.clone().multiplyScalar(L('upperArm')),f0=r.f0.clone().multiplyScalar(L('forearm'));
    const v=target.clone().sub(J.sh),d=Math.max(Math.abs(u0.length()-f0.length())+.05,Math.min(u0.length()+f0.length()-.05,v.length()));
    const elbow=solveHinge(u0,f0,r.ae,d,a.elbow),v0=u0.clone().add(apply(RA(r.ae,elbow),f0));
    const pole=J.el.clone().sub(J.sh),Rs=basis(v,pole).multiply(basis(v0,u0).transpose());
    return{...a,shoulder:fromEuler(Rs,s),elbow}}
  // ---- bake to the kit's position format (what the sprite renderer reads) ----
  function bake(A){const J=fk(A),P={hipY:r3(A.height),hipW,lean:A.waist[0],twist:A.waist[1],roll:A.waist[2],yaw:A.yaw,headYaw:A.neck[0],headPitch:A.neck[1]};
    for(const[k,s]of Object.entries(SIDES)){const j=J.legs[k],a=A.legs[k];
      P[s<0?'near':'far']={ball:arr(j.ball),footYaw:r3(j.footYaw),rjKnee:arr(j.knee),rjHock:arr(j.hock),legFwd:arr(j.legFwd),footPitch:a.foot[0],toes:a.toes.map(t=>t.slice())}}
    for(const[k,s]of Object.entries(SIDES)){const j=J.arms[k],a=A.arms[k];
      const o={elbow:arr(j.el.clone().sub(j.sh)),hand:arr(j.ha.clone().sub(j.sh)),wrist:a.wrist.slice()};
      if(j.aim){o.aim=arr(j.aim);o.weapon=true}P[s<0?'armN':'armF']=o}
    return P}
  // ---- convert an old position-format pose (kit format) into angles, keeping where its feet and hands were ----
  function fromKitPose(P){const A=restAngles(P.hipY,P.yaw||0);A.waist=[P.lean||0,P.twist||0,P.roll||0];A.neck=[P.headYaw||0,P.headPitch||0];
    const old=legacyJoints(P);
    for(const[k,s]of Object.entries(SIDES)){const r=rest.legs[k],o=old.legs[k],leg=s<0?P.near:P.far;
      A.legs[k].hock=angleBetween(o.hock.clone().sub(o.knee),o.ball.clone().sub(o.hock))-angleBetween(r.s0,r.m0);
      A.legs[k].toes=(leg.toes||[[0,0],[0,0],[0,0]]).map(t=>t.slice());
      // aim the knee where it was: pole from the old knee
      const tmp=structuredClone(A);tmp.legs[k].hip=[0,0,0];
      let a=solveLegPole(tmp,k,o.ball,o.knee.clone().sub(o.hip));A.legs[k]={...A.legs[k],hip:a.hip,knee:a.knee};
      A.legs[k].foot=[0,((leg.footYaw??0)-r.footYaw)*s-a.hip[2]]}
    for(const[k,s]of Object.entries(SIDES)){const r=rest.arms[k],o=old.arms[k],arm=s<0?P.armN:P.armF;
      A.arms[k].elbow=angleBetween(o.el.clone().sub(o.sh),o.ha.clone().sub(o.el))-angleBetween(r.u0,r.f0);
      const a=solveArmPole(A,k,o.ha,o.el.clone().sub(o.sh));A.arms[k]={...A.arms[k],shoulder:a.shoulder,elbow:a.elbow};
      if(r.aim&&arm.aim){                                            // wrist angles that point the rifle where it pointed
        const want=Va(arm.aim).normalize();let best=[0,0],be=9;
        for(const[step,span]of[[4,88],[.5,4],[.05,.5]]){const[c0,c1]=best;      // coarse to fine search
          for(let b=c0-span;b<=c0+span+1e-9;b+=step)for(let t=c1-span;t<=c1+span+1e-9;t+=step){
            A.arms[k].wrist=[b,t];const e=fk(A).arms[k].aim.distanceTo(want);if(e<be){be=e;best=[b,t]}}}
        A.arms[k].wrist=best.map(x=>Math.round(x*10)/10)}}
    return A}
  function solveLegPole(A,k,target,pole){const s=SIDES[k],r=rest.legs[k],a=A.legs[k];
    const t0=r.t0.clone().multiplyScalar(L('thigh')),lower=r.s0.clone().multiplyScalar(L('shin')).add(apply(RA(r.ah,a.hock),r.m0.clone().multiplyScalar(L('meta'))));
    const hip=V(hipW*s,A.height,r.hip.z),v=target.clone().sub(hip),d=Math.max(Math.abs(t0.length()-lower.length())+.05,Math.min(t0.length()+lower.length()-.05,v.length()));
    const knee=solveHinge(t0,lower,r.ak,d,0),v0=t0.clone().add(apply(RA(r.ak,knee),lower));
    return{hip:fromEuler(basis(v,pole).multiply(basis(v0,t0).transpose()),s),knee}}
  function solveArmPole(A,k,target,pole){const s=SIDES[k],r=rest.arms[k],a=A.arms[k],sh=r.sh.clone().setY(r.sh.y+A.height-hy0);
    const u0=r.u0.clone().multiplyScalar(L('upperArm')),f0=r.f0.clone().multiplyScalar(L('forearm'));
    const v=target.clone().sub(sh),d=Math.max(Math.abs(u0.length()-f0.length())+.05,Math.min(u0.length()+f0.length()-.05,v.length()));
    const elbow=solveHinge(u0,f0,r.ae,d,a.elbow),v0=u0.clone().add(apply(RA(r.ae,elbow),f0));
    return{shoulder:fromEuler(basis(v,pole).multiply(basis(v0,u0).transpose()),s),elbow}}
  // ---- limits ----
  function clampAngles(A){const c=(v,[lo,hi])=>Math.max(lo,Math.min(hi,v)),cs=(v,ls)=>v.map((x,i)=>c(x,ls[i]));
    A.height=c(A.height,LIMITS.height);A.yaw=c(A.yaw,LIMITS.yaw);A.waist=cs(A.waist,LIMITS.waist);A.neck=cs(A.neck,LIMITS.neck);
    for(const k in SIDES){const l=A.legs[k],a=A.arms[k];l.hip=cs(l.hip,LIMITS.hip);l.knee=c(l.knee,LIMITS.knee);l.hock=c(l.hock,LIMITS.hock);
      l.foot=cs(l.foot,LIMITS.foot);l.toes=l.toes.map(t=>cs(t,LIMITS.toe));a.shoulder=cs(a.shoulder,LIMITS.shoulder);a.elbow=c(a.elbow,LIMITS.elbow);a.wrist=cs(a.wrist,LIMITS.wrist)}
    return A}
  // the export stance's angles; the rifle's resting direction is defined so the export stance has a straight wrist
  const exportAngles=fromKitPose(refPose);
  if(refPose.armN.weapon){const Je=fk(exportAngles).arms.R;rest.arms.R.aim=apply(Je.Rhand.clone().transpose(),Va(refPose.armN.aim||[0,-.4,1]).normalize())}
  const bindAngles=restAngles(hy0,0);                    // the rest (bind) pose; meshes are exported in it (export_mesh.py)
  return{rest,fk,bake,solveLeg,solveArm,fromKitPose,clampAngles,lengths,exportAngles,bindAngles}}

// ---- states ----
// Sheet columns: 0-3 idle loop, 4-12 in-between speeds (derived), 13 moving (the key pose, ground or air), 14/15 brake.
// Speeding up blends idle -> moving; the torso, head and arms lead (tu) and the legs and body height follow (tl).
export const MOVE=13;
const mix=(a,b,t)=>typeof a==='number'?a+(b-a)*t:Array.isArray(a)?a.map((x,i)=>mix(x,b[i],t)):a&&typeof a==='object'?Object.fromEntries(Object.keys(a).map(k=>[k,mix(a[k],b[k],t)])):a;
export function blendMove(idle,move,tu,tl){
  return{...structuredClone(idle),yaw:mix(idle.yaw,move.yaw,tu),waist:mix(idle.waist,move.waist,tu),neck:mix(idle.neck,move.neck,tu),arms:mix(idle.arms,move.arms,tu),
    height:mix(idle.height,move.height,tl),legs:mix(idle.legs,move.legs,tl)}}
// the in-between sheet columns 4-12: torso level a (0..2) -> tu (a+1)/3, leg level b (0..2) -> tl b/2
export function deriveSheet(poses){const r=x=>typeof x==='number'?Math.round(x*10)/10:Array.isArray(x)?x.map(r):x&&typeof x==='object'?Object.fromEntries(Object.entries(x).map(([k,v])=>[k,r(v)])):x;
  for(let a=0;a<3;a++)for(let b=0;b<3;b++)poses[4+a*3+b]=r(blendMove(poses[0],poses[MOVE],(a+1)/3,b/2));return poses}
export const STATE_NAMES=['idle 1','idle 2','idle 3','idle 4',...[1,2,3].flatMap(a=>[1,2,3].map(b=>`(auto) speeding up: torso ${a}/3, legs ${b}/3`)),'moving','brake','brake hard'];

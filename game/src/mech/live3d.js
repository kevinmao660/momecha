// Live pixel-art mech renderer (Three.js). Draws a mech from its exported 3D pieces into a small canvas that looks like
// the sprite pipeline's output (art/mechkit/mech3.py): same camera, palette ramps, shading formula, cleanup and outline.
// Used by spike3d.html (side-by-side with the sprite sheet), the pose editor, and the game.
//   standalone (own canvas):  const m = await createLiveMech({canvas});  m.pose(yawDeg, poseDict, head, weapon);  m.render();
//   in the game (shared renderer): createLiveMech({renderer, timing:false}) and m.render(target) draws into a W x H
//   render target, which the world then draws as a sprite (nothing is copied back to the CPU).
// Meshes come from art/mechkit/export_mesh.py; poses (joint angles) from prototype/mech/heron_poses.json, edited in editor.html.
import * as THREE from 'three';
import {createRig,frameAt} from './rig.js';
// detail: pixel density relative to the game (1 = game sprites; the pose editor uses 2-3 for close work)
// data: share one pose file between several renderers (the editor's big view and its game-size previews)
// renderer: share an existing WebGLRenderer (the game's); timing: wait for the GPU after each render to measure it
export async function createLiveMech({canvas=document.createElement('canvas'),renderer:shared=null,timing=true,base='mech/',name='ac_heron',poseFile='heron_poses.json',detail=1,data:sharedData=null}={}){
  // same camera as the sprite renderer (mech3.sprite via heron_sheet.py): 120 px frame, ground at y=106, 1.1825 px per unit, 38° pitch
  const W=Math.round(120*detail),H=W,OX=60*detail,OY=106*detail,SCALE=1.1825*detail,PITCH=38,IYAW=-35,SS=4,D=Math.PI/180;
  const meta=await (await fetch(base+name+'.json',{cache:'no-store'})).json();
  const buf=await (await fetch(base+meta.bin,{cache:'no-store'})).arrayBuffer();

  const renderer=shared||new THREE.WebGLRenderer({canvas,antialias:false,alpha:true,preserveDrawingBuffer:true});
  if(!shared){renderer.setPixelRatio(1);renderer.setSize(W,H,false)}
  // pass 1: a 4x supersampled buffer of material, shade value, part group and AO per sample (plus depth)
  const gbuf=new THREE.WebGLRenderTarget(W*SS,H*SS,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthTexture:new THREE.DepthTexture(W*SS,H*SS)});
  const NEAR=1,FAR=400,SHADOW=1024;
  // shadow map: depth seen from the key light, which (as in the sprite renderer) is fixed relative to the camera
  const sTarget=new THREE.WebGLRenderTarget(SHADOW,SHADOW,{depthTexture:new THREE.DepthTexture(SHADOW,SHADOW)});
  const sCam=new THREE.OrthographicCamera(-70,70,70,-70,1,400);
  const depthOnly=new THREE.ShaderMaterial({side:THREE.DoubleSide,colorWrite:false,vertexShader:`void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`void main(){gl_FragColor=vec4(1.);}`});
  const cam=new THREE.OrthographicCamera(-OX/SCALE,(W-OX)/SCALE,OY/SCALE,(OY-H)/SCALE,NEAR,FAR);cam.position.set(0,0,200);
  // editor zoom / pan: zoom multiplies the pixel density, pan is in model units (camera space); the game keeps 1, 0, 0
  let vz=1,vpx=0,vpy=0;
  function setView(z=1,px=0,py=0){vz=z;vpx=px;vpy=py;const s=SCALE*vz;
    cam.left=vpx-OX/s;cam.right=vpx+(W-OX)/s;cam.top=vpy+OY/s;cam.bottom=vpy+(OY-H)/s;cam.updateProjectionMatrix()}
  const getView=()=>({zoom:vz,panX:vpx,panY:vpy});
  const hex=h=>new THREE.Vector3(parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255);
  const v3=a=>new THREE.Vector3(...a).normalize();
  const gMat=new THREE.ShaderMaterial({side:THREE.DoubleSide,
    uniforms:{uL:{value:v3(meta.light)},uRim:{value:v3(meta.rim)},uBias:{value:meta.bias},uLift:{value:.2},uHi:{value:0},
      tS:{value:null},uSM:{value:new THREE.Matrix4()},uSRange:{value:1},uSTexel:{value:1/SHADOW}},
    vertexShader:`attribute float mat;attribute float grp;attribute float ao;
      flat varying float vMat;flat varying float vGrp;varying float vAo;varying vec3 vN;varying vec3 vW;
      void main(){vMat=mat;vGrp=grp;vAo=ao;vN=normalize(normalMatrix*normal);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader:`uniform vec3 uL,uRim;uniform float uBias[10];uniform float uLift;uniform float uHi;
      uniform sampler2D tS;uniform mat4 uSM;uniform float uSRange,uSTexel;
      flat varying float vMat;flat varying float vGrp;varying float vAo;varying vec3 vN;varying vec3 vW;
      float shadow(vec3 n){                                    // light is fixed to the camera, like the sprite renderer's
        vec4 lp=uSM*vec4(vW+n*.3,1.);vec3 s=lp.xyz/lp.w*.5+.5;float lit=0.;
        for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
          float z=texture2D(tS,s.xy+vec2(i,j)*uSTexel*2.5).r;lit+=(s.z-z)*uSRange<.6?1.:0.;}
        return lit/25.;
      }
      void main(){
        vec3 n=normalize(vN);if(!gl_FrontFacing)n=-n;
        vec3 V=vec3(0,0,1);
        float sh=shadow(n);
        float diff=clamp(dot(n,uL),0.,1.)*(.4+.6*sh);
        float rim=pow(clamp(1.-abs(dot(n,V)),0.,1.),2.)*clamp(dot(n,uRim),0.,1.);
        vec3 refl=2.*dot(n,uL)*n-uL;float spec=pow(clamp(dot(refl,V),0.,1.),18.)*sh;
        float ao=vAo;
        float v=.08+.8*diff*(.5+.5*ao)+.14*ao+.6*rim+.6*spec+uBias[int(vMat+.5)]+uLift+uHi;   // same formula as mech3.sprite (uHi lightens the editor's selection)
        gl_FragColor=vec4(vMat/255.,clamp(v*.5,0.,1.),vGrp/255.,max(ao,1./255.));
      }`});
  // pass 2, the way mech3.sprite does it, at the sprite's own resolution:
  //  2a classify each pixel from its 4x4 samples (coverage >= 45%, majority part, 5-step shade) -> float buffer (mat, level, part, depth or -1)
  //  2b clean twice: a lone pixel whose 3+ same-part neighbours all differ from it takes their majority shade
  //  2c colour: ramp lookup, lit top/left edges, outline around the silhouette
  const pal=[];for(const r of meta.palette)for(let i=0;i<5;i++)pal.push(hex(r[i]));
  const cellRT=()=>new THREE.WebGLRenderTarget(W,H,{type:THREE.FloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthBuffer:false});
  const cellsA=cellRT(),cellsB=cellRT();
  const fullVS=`void main(){gl_Position=vec4(position.xy,0.,1.);}`;
  const classify=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader:fullVS,
    uniforms:{tG:{value:gbuf.texture},tD:{value:gbuf.depthTexture},uTh:{value:meta.thresholds},uRange:{value:FAR-NEAR}},
    fragmentShader:`uniform sampler2D tG;uniform sampler2D tD;uniform float uTh[4];uniform float uRange;
      struct Cell{bool cov;int mt;int lv;int gid;float dep;};
      Cell cell(ivec2 p){
        Cell c=Cell(false,0,0,0,0.);
        if(p.x<0||p.y<0||p.x>=${W}||p.y>=${H})return c;
        int g[16];int m[16];float v[16];float a[16];float d[16];int hits=0;int gm=-1;int gn=0;int gg=0;float gd=1e9;
        for(int j=0;j<${SS};j++)for(int i=0;i<${SS};i++){
          int k=j*${SS}+i;ivec2 q=p*${SS}+ivec2(i,j);vec4 s=texelFetch(tG,q,0);
          g[k]=-1;m[k]=-1;
          if(s.a>0.){hits++;m[k]=int(s.r*255.+.5);g[k]=int(s.b*255.+.5);v[k]=s.g*2.;a[k]=s.a;d[k]=texelFetch(tD,q,0).r*uRange;
            if(m[k]>=7&&(gm<0||m[k]==gm)){gm=m[k];gn++;gg=g[k];gd=min(gd,d[k]);}}
        }
        if(float(hits)<16.*.45)return c;
        c.cov=true;
        if(gm>=0){c.mt=gm;c.lv=1;c.gid=gg;c.dep=gd;return c;}            // any glow sample makes a glow pixel
        int best=0,bn=0;
        for(int k=0;k<16;k++){if(g[k]<0)continue;int n=0;for(int q=0;q<16;q++)if(g[q]==g[k])n++;if(n>bn){bn=n;best=k;}}
        int G=g[best];float sv=0.,sa=0.,sd=0.;
        for(int k=0;k<16;k++)if(g[k]==G){sv+=v[k];sa+=a[k];sd+=d[k];}
        float val=sv/float(bn),ao=sa/float(bn);int l=0;for(int t=0;t<4;t++)if(val>uTh[t])l++;
        if(ao<.42)l=0;
        c.mt=m[best];c.lv=l;c.gid=G;c.dep=sd/float(bn);return c;
      }
      void main(){Cell c=cell(ivec2(gl_FragCoord.xy));gl_FragColor=c.cov?vec4(c.mt,c.lv,c.gid,c.dep):vec4(-1.,0.,-1.,-1.);}`});
  const clean=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader:fullVS,uniforms:{tC:{value:null}},
    fragmentShader:`uniform sampler2D tC;
      void main(){
        ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=texelFetch(tC,p,0);gl_FragColor=c;
        if(c.w<0.||c.x>=7.||p.x<1||p.y<1||p.x>${W-2}||p.y>${H-2})return;        // uncovered, glow or border: leave
        float nb[4];int n=0;ivec2 o[4]=ivec2[4](ivec2(1,0),ivec2(-1,0),ivec2(0,1),ivec2(0,-1));
        for(int i=0;i<4;i++){vec4 q=texelFetch(tC,p+o[i],0);if(q.w>=0.&&q.x==c.x&&q.z==c.z){nb[n]=q.y;n++;}}
        if(n<3)return;
        for(int i=0;i<4;i++)if(i<n&&nb[i]==c.y)return;                       // some neighbour agrees: keep
        for(int i=0;i<4;i++){if(i>=n)break;int m=0;for(int j=0;j<4;j++)if(j<n&&nb[j]==nb[i])m++;if(m>=3){gl_FragColor.y=nb[i];return;}}
      }`});
  const finalMat=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,vertexShader:fullVS,
    uniforms:{tC:{value:null},uPal:{value:pal},uOut:{value:hex(meta.outline)}},
    fragmentShader:`uniform sampler2D tC;uniform vec3 uPal[50];uniform vec3 uOut;
      vec4 at(ivec2 p){return(p.x<0||p.y<0||p.x>=${W}||p.y>=${H})?vec4(-1.,0.,-1.,-1.):texelFetch(tC,p,0);}
      void main(){
        ivec2 p=ivec2(gl_FragCoord.xy);vec4 c=at(p),up=at(p+ivec2(0,1)),dn=at(p-ivec2(0,1)),lf=at(p-ivec2(1,0)),rt=at(p+ivec2(1,0));
        if(c.w<0.){gl_FragColor=(up.w>=0.||dn.w>=0.||lf.w>=0.||rt.w>=0.)?vec4(uOut,1.):vec4(0.);return;}
        int mt=int(c.x+.5),l=int(c.y+.5);
        if((mt==0||mt==1||mt==3||mt==6)&&l>=1){                              // lit edges (A,J,W,T) catch a highlight
          bool u=up.w<0.||(up.z!=c.z&&up.w>c.w+.4),le=lf.w<0.||(lf.z!=c.z&&lf.w>c.w+.4);
          if(u||le)l++;
        }
        gl_FragColor=vec4(mt>=7?uPal[mt*5+1]:uPal[mt*5+clamp(l,0,4)],1.);
      }`});
  // repaint: ramps is a full palette (one 5-colour ramp per material, as meta.palette); null restores the mech's own
  function setPalette(ramps=null){let i=0;for(const r of ramps||meta.palette)for(let j=0;j<5;j++)pal[i++].copy(hex(r[j]))}
  const postScene=new THREE.Scene(),postCam=new THREE.OrthographicCamera(-1,1,1,-1,0,1);
  const quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),classify);postScene.add(quad);
  function postPass(mat,target){quad.material=mat;renderer.setRenderTarget(target);renderer.render(postScene,postCam)}

  // meshes
  function geo(k){const L=meta.pieces[k],g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(new Float32Array(buf,L.pos,L.count*3),3));
    g.setAttribute('normal',new THREE.BufferAttribute(new Int8Array(buf,L.nrm,L.count*3),3,true));
    g.setAttribute('mat',new THREE.BufferAttribute(new Uint8Array(buf,L.mat,L.count),1));
    g.setAttribute('grp',new THREE.BufferAttribute(new Uint8Array(buf,L.grp,L.count),1));
    g.setAttribute('ao',new THREE.BufferAttribute(new Uint8Array(buf,L.ao,L.count),1,true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(buf,L.idx,L.tris*3),1));return g}
  const mk=k=>{const m=new THREE.Mesh(geo(k),gMat);m.frustumCulled=false;return m};
  const scene=new THREE.Scene();
  {const L=v3(meta.light),c=new THREE.Vector3(0,22,0);sCam.position.copy(L).multiplyScalar(200).add(c);sCam.lookAt(c);sCam.updateMatrixWorld();
   gMat.uniforms.tS.value=sTarget.depthTexture;gMat.uniforms.uSM.value.multiplyMatrices(sCam.projectionMatrix,sCam.matrixWorldInverse);gMat.uniforms.uSRange.value=sCam.far-sCam.near}
  // pose file (format 2): {rig:{lengths}, names, poses: joint angles, baked: kit positions for the sprite renderer}
  const data=sharedData||await (await fetch(base+poseFile,{cache:'no-store'})).json();
  const poses=data.poses,POSE_NAMES=data.names;
  const root=new THREE.Group();root.matrixAutoUpdate=false;scene.add(root);
  const piece={},heads={},weapons={};
  for(const k in meta.pieces){const m=mk(k);m.matrixAutoUpdate=false;m.userData.key=k;root.add(m);
    if(k.startsWith('head/'))heads[k.slice(5)]=m;else if(k.startsWith('weapon/'))weapons[k.slice(7)]=m;else piece[k]=m}
  // ---- posing: poses are joint angles (rig.js); each piece moves rigidly with its bone, from the stance it was exported
  // in (the spec's refPose) to the current pose, stretched along the bone if the rig's lengths differ from the export ----
  const V=(x,y,z)=>new THREE.Vector3(x,y,z);
  const T=v=>new THREE.Matrix4().makeTranslation(v.x,v.y,v.z);
  const RX=a=>new THREE.Matrix4().makeRotationX(a*D),RY=a=>new THREE.Matrix4().makeRotationY(a*D),RZ=a=>new THREE.Matrix4().makeRotationZ(a*D);
  const skel=createRig(meta.refPose,data.rig.lengths);                 // the live rig (lengths can change in the editor)
  const rigE=createRig(meta.refPose),JE=rigE.fk(meta.exportPose?rigE.bindAngles:rigE.exportAngles);   // the stance the meshes were exported in (the rig's bind pose), at lengths 1
  const REFHY=meta.refPose.hipY;
  const along=(d,sc)=>{const n=d.clone().normalize(),k=sc-1,m=new THREE.Matrix4();          // scale by sc along direction d
    m.set(1+k*n.x*n.x,k*n.x*n.y,k*n.x*n.z,0, k*n.y*n.x,1+k*n.y*n.y,k*n.y*n.z,0, k*n.z*n.x,k*n.z*n.y,1+k*n.z*n.z,0, 0,0,0,1);return m};
  const tr=m=>m.clone().transpose();
  // p -> oC + RC RE^T S (p - oE): rotate a piece from its export stance into the current pose
  const boneM=(oE,RE,oC,RC,dirE,sc=1)=>T(oC).multiply(RC).multiply(tr(RE)).multiply(along(dirE,sc)).multiply(T(oE.clone().negate()));
  const fr=([u,s,f])=>new THREE.Matrix4().makeBasis(u,s,f);
  const TOE_BASE=[-24,0,24];
  function toeLocal(k,i,A){const e=JE.legs[k],[t,c]=A.legs[k].toes[i]||[0,0],root=e.ball.clone().add(V(0,.9,0)),side=new THREE.Vector3().crossVectors(V(0,1,0),e.fwd),a=TOE_BASE[i]*D;
    const d=e.fwd.clone().multiplyScalar(Math.cos(a)).addScaledVector(side,Math.sin(a)).applyMatrix4(RY(t)),n=new THREE.Vector3().crossVectors(d,V(0,-1,0)).normalize();
    return T(root).multiply(new THREE.Matrix4().makeRotationAxis(n,c*D)).multiply(RY(t)).multiply(T(root.clone().negate()))}
  function upperM(A){const pu=V(0,A.height+5,-1);return T(pu).multiply(RY(A.waist[1])).multiply(RX(A.waist[0])).multiply(RZ(A.waist[2])).multiply(T(pu.clone().negate()))}
  function pose(yaw,A,head,weapon){
    root.matrix.copy(RX(PITCH)).multiply(RY(yaw));
    const J=skel.fk(A),dy=A.height-REFHY,up=upperM(A);
    piece.upper.matrix.copy(up).multiply(T(V(0,dy,0)));
    for(const k of['R','L']){const sd=k==='R'?-1:1,c=J.legs[k],e=JE.legs[k],ca=J.arms[k],ea=JE.arms[k];
      const leg=(n,oe,oc,Re,Rc,ne,nc)=>piece[`leg${sd}/${n}`].matrix.copy(boneM(oe,Re,oc,Rc,ne.clone().sub(oe),nc.distanceTo(oc)/ne.distanceTo(oe)));
      leg('thigh',e.hip,c.hip,e.Rh,c.Rh,e.knee,c.knee);leg('shin',e.knee,c.knee,e.Rk,c.Rk,e.hock,c.hock);leg('meta',e.hock,c.hock,e.Rhk,c.Rhk,e.ball,c.ball);
      const foot=boneM(e.ball,e.Rf,c.ball,c.Rf,V(1,0,0));piece[`leg${sd}/foot`].matrix.copy(foot);
      for(let i=0;i<3;i++)piece[`leg${sd}/toe${i}`].matrix.copy(foot.clone().multiply(toeLocal(k,i,A)));
      // arms follow the forearm frame the way the kit builds them (kit2.frame_at), stretched to the rig's lengths
      const seg=(n,a0,b0,a1,b1)=>piece[`arm${sd}/${n}`].matrix.copy(up.clone().multiply(T(a1)).multiply(fr(frameAt(a1,b1))).multiply(tr(fr(frameAt(a0,b0)))).multiply(along(b0.clone().sub(a0),b1.distanceTo(a1)/b0.distanceTo(a0))).multiply(T(a0.clone().negate())));
      seg('ua',ea.sh,ea.el,ca.sh,ca.el);seg('fa',ea.el,ea.ha,ca.el,ca.ha);
      const hand=up.clone().multiply(boneM(ea.ha,ea.Rhand,ca.ha,ca.Rhand,V(1,0,0)));piece[`arm${sd}/hand`].matrix.copy(hand);
      if(sd<0)for(const w in weapons){weapons[w].visible=w===weapon;weapons[w].matrix.copy(hand)}}       // the weapon rides in the right hand
    const ph=V(0,A.height+16,0),headM=up.clone().multiply(T(ph)).multiply(RY(A.neck[0])).multiply(RX(-A.waist[0]*meta.headLevel+A.neck[1])).multiply(T(ph.clone().negate())).multiply(T(V(0,dy,0)));
    for(const h in heads){heads[h].visible=h===head;heads[h].matrix.copy(headM)}
    scene.updateMatrixWorld(true)}
  const times=[];
  // target: a render target to draw into (null: the renderer's canvas)
  function render(target=null){
    const t0=performance.now();
    scene.overrideMaterial=depthOnly;renderer.setRenderTarget(sTarget);renderer.clear();renderer.render(scene,sCam);scene.overrideMaterial=null;
    renderer.setRenderTarget(gbuf);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,cam);
    postPass(classify,cellsA);clean.uniforms.tC.value=cellsA.texture;postPass(clean,cellsB);clean.uniforms.tC.value=cellsB.texture;postPass(clean,cellsA);
    finalMat.uniforms.tC.value=cellsA.texture;renderer.setRenderTarget(target);renderer.clear();postPass(finalMat,target);
    if(timing){renderer.getContext().finish();times.push(performance.now()-t0);if(times.length>60)times.shift()}}
  // blend two poses field by field (numbers and number arrays), for smooth motion between sheet poses
  const lerpPose=(A,B,t)=>{if(typeof A==='number')return A+(B-A)*t;if(Array.isArray(A))return A.map((x,i)=>lerpPose(x,B[i],t));
    if(A&&typeof A==='object'){const o={};for(const k in A)o[k]=k in B?lerpPose(A[k],B[k],t):A[k];return o}return t<.5?A:B};
  // where things are, for the pose editor: joints from the rig (legs in mech space, arms in torso space), the waist
  // and view rotations, and a projector from mech space to pixels
  function layout(yaw,A){const root=RX(PITCH).multiply(RY(yaw));
    return {J:skel.fk(A),upper:upperM(A),root,toCam:v=>v.clone().applyMatrix4(root),toScreen:v=>{const c=v.clone().applyMatrix4(root);return{x:OX+(c.x-vpx)*SCALE*vz,y:OY-(c.y-vpy)*SCALE*vz,z:c.z}}}}
  // editor: which piece is under a pixel of the last render (uses the part-group ids in the 4x buffer), and lighten pieces
  const pickBuf=new Uint8Array(4);
  function pick(px,py){if(px<0||py<0||px>=W||py>=H)return null;
    renderer.readRenderTargetPixels(gbuf,Math.floor(px)*SS+SS/2,(H-1-Math.floor(py))*SS+SS/2,1,1,pickBuf);
    return pickBuf[3]?meta.gidPiece[String(pickBuf[2])]||null:null}
  let gHi=null;
  function highlight(keys){if(!gHi){gHi=gMat.clone();gHi.uniforms.uHi.value=.2;for(const k of['tS','uSM','uSRange','uSTexel'])gHi.uniforms[k]=gMat.uniforms[k]}
    const on=new Set(keys||[]);root.traverse(o=>{if(o.isMesh){const k=o.userData.key;o.material=on.has(k)||(k&&k.startsWith('weapon/')&&on.has('weapon'))||(k&&k.startsWith('head/')&&on.has('head'))?gHi:gMat}})}
  // reload the pose file (after the editor saves)
  const reloadPoses=async()=>{const d=await (await fetch(base+poseFile,{cache:'no-store'})).json();poses.splice(0,poses.length,...d.poses);Object.assign(data.rig.lengths,d.rig.lengths);return poses};
  return {canvas:shared?null:canvas,W,H,SG:OY,SCALE,detail,TOE_BASE,meta,data,poses,POSE_NAMES,pose,render,setPalette,times,lerpPose,renderer,skel,layout,reloadPoses,pick,highlight,setView,getView,OX,OY};
}

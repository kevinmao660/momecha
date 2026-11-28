// Live pixel-art mech renderer (Three.js). Draws a mech from its exported 3D pieces into a small canvas that looks like
// the sprite pipeline's output (art/mechkit/mech3.py): same camera, palette ramps, shading formula, cleanup and outline.
// Used by spike3d.html (side-by-side with the sprite sheet) and by the game (index.html, L key).
//   const m = await createLiveMech({canvas});  m.pose(yawDeg, poseDict, head, weapon);  m.render();
// Meshes come from art/mechkit/export_mesh.py, poses from art/sprites/heron_sheet.py --poses.
import * as THREE from 'three';
export async function createLiveMech({canvas=document.createElement('canvas'),base='mech/',name='ac_heron',poseFile='heron_poses.json'}={}){
  // same camera as the sprite renderer (mech3.sprite via heron_sheet.py): 120 px frame, ground at y=106, 1.1825 px per unit, 38° pitch
  const W=120,H=120,OX=60,OY=106,SCALE=1.1825,PITCH=38,IYAW=-35,SS=4,D=Math.PI/180;
  const meta=await (await fetch(base+name+'.json',{cache:'no-store'})).json();
  const buf=await (await fetch(base+meta.bin,{cache:'no-store'})).arrayBuffer();

  const renderer=new THREE.WebGLRenderer({canvas,antialias:false,alpha:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(1);renderer.setSize(W,H,false);
  // pass 1: a 4x supersampled buffer of material, shade value, part group and AO per sample (plus depth)
  const gbuf=new THREE.WebGLRenderTarget(W*SS,H*SS,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter,depthTexture:new THREE.DepthTexture(W*SS,H*SS)});
  const NEAR=1,FAR=400,SHADOW=1024;
  // shadow map: depth seen from the key light, which (as in the sprite renderer) is fixed relative to the camera
  const sTarget=new THREE.WebGLRenderTarget(SHADOW,SHADOW,{depthTexture:new THREE.DepthTexture(SHADOW,SHADOW)});
  const sCam=new THREE.OrthographicCamera(-70,70,70,-70,1,400);
  const depthOnly=new THREE.ShaderMaterial({side:THREE.DoubleSide,colorWrite:false,vertexShader:`void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,fragmentShader:`void main(){gl_FragColor=vec4(1.);}`});
  const cam=new THREE.OrthographicCamera(-OX/SCALE,(W-OX)/SCALE,OY/SCALE,(OY-H)/SCALE,NEAR,FAR);cam.position.set(0,0,200);
  const hex=h=>new THREE.Vector3(parseInt(h.slice(1,3),16)/255,parseInt(h.slice(3,5),16)/255,parseInt(h.slice(5,7),16)/255);
  const v3=a=>new THREE.Vector3(...a).normalize();
  const gMat=new THREE.ShaderMaterial({side:THREE.DoubleSide,
    uniforms:{uL:{value:v3(meta.light)},uRim:{value:v3(meta.rim)},uBias:{value:meta.bias},uLift:{value:.2},
      tS:{value:null},uSM:{value:new THREE.Matrix4()},uSRange:{value:1},uSTexel:{value:1/SHADOW}},
    vertexShader:`attribute float mat;attribute float grp;attribute float ao;
      flat varying float vMat;flat varying float vGrp;varying float vAo;varying vec3 vN;varying vec3 vW;
      void main(){vMat=mat;vGrp=grp;vAo=ao;vN=normalize(normalMatrix*normal);vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
    fragmentShader:`uniform vec3 uL,uRim;uniform float uBias[10];uniform float uLift;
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
        float v=.08+.8*diff*(.5+.5*ao)+.14*ao+.6*rim+.6*spec+uBias[int(vMat+.5)]+uLift;   // same formula as mech3.sprite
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
  const poses=await (await fetch(base+poseFile,{cache:'no-store'})).json();
  const POSE_NAMES=['idle 1','idle 2','idle 3','idle 4','move: lean 1, legs 1','move: lean 1, legs 2','move: lean 1, legs 3','move: lean 2, legs 1','move: lean 2, legs 2','move: lean 2, legs 3','move: lean 3, legs 1','move: lean 3, legs 2','move: lean 3, legs 3 (fast)','flight','brake','brake hard'];
  const root=new THREE.Group();root.matrixAutoUpdate=false;scene.add(root);
  const piece={},heads={},weapons={};
  for(const k in meta.pieces){const m=mk(k);m.matrixAutoUpdate=false;root.add(m);
    if(k.startsWith('head/'))heads[k.slice(5)]=m;else if(k.startsWith('weapon/'))weapons[k.slice(7)]=m;else piece[k]=m}
  // ---- pose solver: the same joint placement as the kit (build_ac + legac_rj + armac_kite), in torso space ----
  const V=(x,y,z)=>new THREE.Vector3(x,y,z),Va=a=>V(a[0],a[1],a[2]);
  const T=v=>new THREE.Matrix4().makeTranslation(v.x,v.y,v.z);
  const RX=a=>new THREE.Matrix4().makeRotationX(a*D),RY=a=>new THREE.Matrix4().makeRotationY(a*D),RZ=a=>new THREE.Matrix4().makeRotationZ(a*D);
  function joints(P){
    const hy=P.hipY,J={hy};
    [[-1,P.near],[1,P.far]].forEach(([sd,leg])=>{
      const hip=V((P.hipW??7)*sd,hy,leg.hipZ??0),ball=Va(leg.ball),fa=(leg.footYaw??0)*D,fwd=V(Math.sin(fa),0,Math.cos(fa));
      const knee=hip.clone().add(V(sd*.8,-hy*.3,0)).addScaledVector(fwd,9);          // legac_rj: knee juts forward
      const hock=V(ball.x,hy*.46,ball.z).addScaledVector(fwd,-7);                      // raised hock behind the foot
      J['leg'+sd]={hip,knee,hock,ball,fwd}});
    [[-1,P.armN],[1,P.armF]].forEach(([sd,arm])=>{
      const sh=V(11.5*sd,hy+14,0);J['arm'+sd]={sh,el:sh.clone().add(Va(arm.elbow)),ha:sh.clone().add(Va(arm.hand)),aim:arm.weapon?Va(arm.aim||[0,-.4,1]).normalize():null}});
    return J}
  // bone frames: origin + orthonormal basis (first axis along the bone); a bone moves rigidly from the reference frame to
  // the current one, stretching along its length if the joints moved apart (the kit rebuilds parts between joints the same way)
  function basis(u,aux){const e1=u.clone().normalize(),e2=aux.clone().addScaledVector(e1,-aux.dot(e1)).normalize();return[e1,e2,new THREE.Vector3().crossVectors(e1,e2)]}
  function frameAt(a,b){const u=b.clone().sub(a).normalize(),s=new THREE.Vector3().crossVectors(Math.abs(u.y)<.9?V(0,1,0):V(0,0,1),u).normalize();return[u,s,new THREE.Vector3().crossVectors(u,s)]}   // kit2.frame_at
  function look(a){const up=Math.abs(a.y)<.95?V(0,1,0):V(1,0,0),x=new THREE.Vector3().crossVectors(up,a).normalize();return[a.clone(),x,new THREE.Vector3().crossVectors(a,x)]}  // r3d.look (reordered: along first)
  const F=(o,B,sx=1)=>new THREE.Matrix4().makeBasis(B[0].clone().multiplyScalar(sx),B[1],B[2]).setPosition(o);
  function bones(J){const b={};
    for(const sd of[-1,1]){const L=J['leg'+sd],A=J['arm'+sd];
      b[`leg${sd}/thigh`]=[L.hip,basis(L.knee.clone().sub(L.hip),L.fwd),L.knee.distanceTo(L.hip)];
      b[`leg${sd}/shin`]=[L.knee,basis(L.hock.clone().sub(L.knee),L.fwd),L.hock.distanceTo(L.knee)];
      b[`leg${sd}/meta`]=[L.hock,basis(L.ball.clone().sub(L.hock),L.fwd),L.ball.distanceTo(L.hock)];
      b[`leg${sd}/foot`]=[L.ball,basis(L.fwd,V(0,1,0)),1];
      b[`arm${sd}/ua`]=[A.sh,frameAt(A.sh,A.el),A.el.distanceTo(A.sh)];
      b[`arm${sd}/fa`]=[A.el,frameAt(A.el,A.ha),A.ha.distanceTo(A.el)];
      if(A.aim)b.weapon=[A.ha,look(A.aim),1]}
    return b}
  const REF=bones(joints(meta.refPose)),REFHY=meta.refPose.hipY;
  const refInv={};for(const k in REF){const[o,B]=REF[k];refInv[k]=F(o,B).invert()}
  function pose(yaw,P,head,weapon){
    root.matrix.copy(RX(PITCH)).multiply(RY(yaw));
    const J=joints(P),cur=bones(J),dy=J.hy-REFHY,lean=P.lean||0;
    // upper body: rebuilt at the new hip height, then turned about the waist (kit: xform(PR[n0:], (0,hy+5,-1), R))
    const pu=V(0,J.hy+5,-1),ph=V(0,J.hy+16,0);
    const upper=T(pu).multiply(RY(P.twist||0)).multiply(RX(lean)).multiply(RZ(P.roll||0)).multiply(T(pu.clone().negate()));
    const move=k=>{const[o,B,len]=cur[k],ref=REF[k];return F(o,B,len/ref[2]).multiply(refInv[k])};
    piece.upper.matrix.copy(upper).multiply(T(V(0,dy,0)));
    for(const k in piece)if(k!=='upper')piece[k].matrix.copy(k.startsWith('arm')?upper.clone().multiply(move(k)):move(k));
    const headM=upper.clone().multiply(T(ph)).multiply(RX(-lean*meta.headLevel)).multiply(T(ph.clone().negate())).multiply(T(V(0,dy,0)));
    for(const h in heads){heads[h].visible=h===head;heads[h].matrix.copy(headM)}
    const wM=upper.clone().multiply(move('weapon'));
    for(const w in weapons){weapons[w].visible=w===weapon;weapons[w].matrix.copy(wM)}
    scene.updateMatrixWorld(true)}
  const times=[];
  function render(){
    const t0=performance.now();
    scene.overrideMaterial=depthOnly;renderer.setRenderTarget(sTarget);renderer.clear();renderer.render(scene,sCam);scene.overrideMaterial=null;
    renderer.setRenderTarget(gbuf);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,cam);
    postPass(classify,cellsA);clean.uniforms.tC.value=cellsA.texture;postPass(clean,cellsB);clean.uniforms.tC.value=cellsB.texture;postPass(clean,cellsA);
    finalMat.uniforms.tC.value=cellsA.texture;renderer.setRenderTarget(null);renderer.clear();postPass(finalMat,null);
    renderer.getContext().finish();times.push(performance.now()-t0);if(times.length>60)times.shift()}
  // blend two poses field by field (numbers and number arrays), for smooth motion between sheet poses
  const lerpPose=(A,B,t)=>{if(typeof A==='number')return A+(B-A)*t;if(Array.isArray(A))return A.map((x,i)=>lerpPose(x,B[i],t));
    if(A&&typeof A==='object'){const o={};for(const k in A)o[k]=k in B?lerpPose(A[k],B[k],t):A[k];return o}return t<.5?A:B};
  return {canvas,W,H,SG:OY,meta,poses,POSE_NAMES,pose,render,times,lerpPose,renderer};
}

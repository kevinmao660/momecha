# Heron game sprite sheet: 8 directions (rows) x 16 poses (columns)
# usage: python3 heron_sheet.py out.png 120 1.1825 38   [direction]
#   120 = frame size px, 1.1825 = model scale (~63 px tall = 10 m, 6.3 px/m), 38 = camera pitch in degrees
# rows: 0 down, 1 down-right, 2 right, 3 up-right, 4 up, 5 up-left, 6 left, 7 down-left
#
# The poses come from game/public/mech/heron_poses.json, the single source shared with the live 3D renderer. A pose is
# joint angles (game/src/mech/rig.js); the pose editor (game/editor.html) also writes each one 'baked' into the kit's
# joint-position format, which is what this script renders. 'yaw' is a facing offset added to the row's direction.
# Columns (game states):
# 0-3   idle loop (breathing), shown in the angled study stance
# 4-12  speeding up, derived from idle + moving (game/src/mech/rig.js deriveSheet): torso level a x leg level b -> 4+a*3+b
# 13    moving (ground and air)
# 14,15 brake light / hard
import sys,json,copy,os;HERE=os.path.dirname(os.path.abspath(__file__));sys.path.insert(0,os.path.join(HERE,'..','mechkit'))
import mech3
from PIL import Image
from concurrent.futures import ProcessPoolExecutor
base=json.load(open(os.path.join(HERE,'..','mechkit','specs','ac_heron.json')))
_data=json.load(open(os.path.join(HERE,'..','..','game','public','mech','heron_poses.json')))
POSES=_data['baked'] if isinstance(_data,dict) else _data          # format 2: {poses (angles), baked (positions)}
RENDER=len(sys.argv)>4   # parsed at import so pool workers see the same settings
F,SC,PITCH=(int(sys.argv[2]),float(sys.argv[3]),float(sys.argv[4])) if RENDER else (120,1.1825,38.)
NP=len(POSES)
def pose_spec(f):
    """the spec for sheet column f, posed"""
    S=copy.deepcopy(base);S['camPitch']=PITCH;S['scale']=SC;S['wear']=0;S['lift']=.2;S['seams']=False
    P=copy.deepcopy(POSES[f]);S['yawOffset']=P.pop('yaw',0);S['pose']=P
    return S
def frame(args):
    d,f=args;S=pose_spec(f)
    im=mech3.sprite(S,d*45+S['yawOffset'],W=F,H=F,ox=F//2,oy=F-round(F*10/88),ss=4,bg=False)
    return d,f,im
if __name__=='__main__':
    out=sys.argv[1];sheet=Image.new('RGBA',(F*NP,F*8))
    jobs=[(d,f) for d in range(8) for f in range(NP)] if len(sys.argv)<6 else [(int(sys.argv[5]),f) for f in range(NP)]
    with ProcessPoolExecutor(4) as ex:
        for d,f,im in ex.map(frame,jobs):sheet.paste(im,(f*F,d*F))
    sheet.save(out)

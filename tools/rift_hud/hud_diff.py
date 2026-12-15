# 左上 HUD 块逐像素差异：参考图缩到 2556×1179（852×393 @3x），与我方截图同坐标比较。
# 区域 REGION（CSS px）：x 0..320, y 0..200 —— 小地图、下方金币框 / 装备格、右侧齿轮 / 圆钮、顶部队友头像。
# 差异像素：RGB 三通道最大差 > TH（默认 40）。热力图：差值 0..255 映射到黑→红→黄，区域外压暗。
import sys, json, numpy as np
from PIL import Image
REF='/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
REGION=(0,0,320,200); TH=int(sys.argv[3]) if len(sys.argv)>3 else 40
ours=Image.open(sys.argv[1]).convert('RGB'); assert ours.size==(2556,1179), ours.size
ref=Image.open(REF).convert('RGB').resize((2556,1179),Image.LANCZOS)
x0,y0,x1,y1=[v*3 for v in REGION]
A=np.array(ours).astype(int)[y0:y1,x0:x1]; R=np.array(ref).astype(int)[y0:y1,x0:x1]
d=np.abs(A-R).max(2); n=int((d>TH).sum()); tot=d.size
out={'shot':sys.argv[1],'region_css':REGION,'region_px':[x0,y0,x1,y1],'threshold':TH,'diff_px':n,'total_px':tot,'pct':round(100*n/tot,2),'mean_absdiff':round(float(d.mean()),2)}
# 第二口径：只数 HUD 元素本身（参考图元素框并集，CSS px）：小地图 57.9,4.6 边长 131.6；金币框 57.3,140.5 / 物品格 100.5,140.5（37.5×37.8）；
# 齿轮圆 (205.4,69.5) 与下方圆钮 (205.4,96) 半径 11.45；队友头像圆心 (206.1+27.2i, 12.4) 半径 8.7 + 血条 (x-7.8, 22.7, 15.7×2)
yy,xx=np.mgrid[y0:y1,x0:x1]/3.0
M=np.zeros(d.shape,bool)
def rect(x,y,w,h): return (xx>=x)&(xx<x+w)&(yy>=y)&(yy<y+h)
def circ(cx,cy,r): return (xx-cx)**2+(yy-cy)**2<=r*r
M|=rect(57.9,4.6,131.6,131.6)|rect(57.3,140.5,37.5,37.8)|rect(100.5,140.5,37.5,37.8)|circ(205.4,69.5,11.45)|circ(205.4,96,11.45)
for i in range(4): cx=206.1+27.2*i; M|=circ(cx,12.4,8.7)|rect(cx-7.8,22.7,15.7,2)
out['mask_px']=int(M.sum()); out['mask_diff_px']=int(((d>TH)&M).sum()); out['mask_pct']=round(100*out['mask_diff_px']/out['mask_px'],2); out['mask_mean_absdiff']=round(float(d[M].mean()),2)
print(json.dumps(out,ensure_ascii=False))
if len(sys.argv)>2 and sys.argv[2]!='-':
    t=np.clip(d/128,0,1)
    heat=np.stack([np.clip(t*2,0,1),np.clip(t*2-1,0,1),np.zeros_like(t)],2)*255
    blend=(0.35*R+0.65*heat).astype(np.uint8)
    full=(np.array(ref)*0.25).astype(np.uint8); full[y0:y1,x0:x1]=blend
    Image.fromarray(full).crop((0,0,x1+60,y1+60)).save(sys.argv[2])

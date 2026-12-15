# gap/rift_hud 手游小地图：量参考图（wr_minimap_ref.png，DPR 3.282）与我方截图（852×393 DPR 3）的同一批元素，输出 CSS px / RGB 对照 → COMPARE.md 用
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
REF='/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
def load(p): return np.array(Image.open(p).convert('RGB')).astype(int)
def border_box(a, x0,y0,x1,y1):
    d=(a.sum(2)<45); sub=d[y0:y1,x0:x1]; rows=np.where(sub.sum(1)>sub.shape[1]*0.55)[0]; cols=np.where(sub.sum(0)>sub.shape[0]*0.55)[0]
    return (cols.min()+x0, rows.min()+y0, cols.max()+x0, rows.max()+y0), (rows, cols)
def run(a, dpr, box_hint, tag):
    (L,T,R,B),(rows,cols)=border_box(a,*box_hint)
    # 边宽：顶边连续“近黑”行数（取中间 x 的列剖面，阈值 sum<60）
    xm=(L+R)//2; col=a[T-3:T+8,xm].sum(1); w_top=int((col<60).sum())
    ym=(T+B)//2+40; row=a[ym,L-3:L+8].sum(1); w_left=int((row<60).sum())
    out={'tag':tag,'dpr':dpr,'box_px':(int(L),int(T),int(R-L+1),int(B-T+1)),'box_css':(round(L/dpr,1),round(T/dpr,1),round((R-L+1)/dpr,1),round((B-T+1)/dpr,1)),'border_px':(w_top,w_left),'border_css':round((w_top+w_left)/2/dpr,2)}
    inner=a[T+int((B-T)*.06):B-int((B-T)*.06), L+int((R-L)*.06):R-int((R-L)*.06)]
    r,g,b=inner[...,0],inner[...,1],inner[...,2]
    def med(m): return tuple(int(v) for v in np.median(inner[m],0)) if m.sum()>50 else None
    out['colors']={'wall(darkest 15%)':med(inner.sum(2)<np.percentile(inner.sum(2),15)),'ground(median of mid 40-70%)':med((inner.sum(2)>np.percentile(inner.sum(2),40))&(inner.sum(2)<np.percentile(inner.sum(2),70))),
      'ring_red':med((r>200)&(g<70)&(b<70)),'ring_blue':med((b>200)&(r<90)&(g>120)&(g<190))}
    # 圆环外径：红 / 蓝环连通域 bbox
    def comps(mask,minpx=120):
        m=np.zeros(a.shape[:2],bool); m[T:B,L:R]=False
        mm=np.zeros(a.shape[:2],bool); mm[T:B,L:R]=((a[T:B,L:R,0]>200)&(a[T:B,L:R,1]<70)&(a[T:B,L:R,2]<70)) if mask=='r' else ((a[T:B,L:R,2]>200)&(a[T:B,L:R,0]<90)&(a[T:B,L:R,1]>120)&(a[T:B,L:R,1]<190))
        lab,n=ndi.label(ndi.binary_closing(mm,iterations=2)); res=[]
        for i,sl in enumerate(ndi.find_objects(lab),1):
            w=sl[1].stop-sl[1].start; h=sl[0].stop-sl[0].start; px=(lab[sl]==i).sum()
            if px>=minpx and 0.7<w/h<1.4: res.append(round(max(w,h)/dpr,1))
        return sorted(res,reverse=True)
    out['ring_diam_css_red']=comps('r'); out['ring_diam_css_blue']=comps('b')
    return out,(L,T,R,B)
if __name__=='__main__':
    ours=load(sys.argv[1]); ref=load(REF)
    ro,rb=run(ref,3.282,(180,5,640,455),'ref'); oo,ob=run(ours,3.0,(150,2,640,440),'ours')
    # 金币框 / 物品格：在小地图下方 y 带内找金色 / 灰色边
    def shop(a,dpr,rb):
        L,T,R,B=rb; y=B+int(8*dpr); band=a[y:y+int(45*dpr), L-int(10*dpr):L+int(110*dpr)]
        gold=(band[...,0]>130)&(band[...,1]>95)&(band[...,2]<110)&(band[...,0]>band[...,2]+60)
        ys,xs=np.where(gold); 
        return None if len(xs)==0 else {'gold_box_css':(round((xs.min()+L-int(10*dpr))/dpr,1),round((ys.min()+y)/dpr,1),round((xs.max()-xs.min()+1)/dpr,1),round((ys.max()-ys.min()+1)/dpr,1))}
    ro['shop']=shop(ref,3.282,rb); oo['shop']=shop(ours,3.0,ob)
    print(json.dumps({'ref':ro,'ours':oo},ensure_ascii=False,indent=1,default=str))

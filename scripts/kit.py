"""Generate the printable field guide with ReportLab. No live data or network access."""
import os,sys
from pathlib import Path
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.utils import simpleSplit

outfile = sys.argv[1] if len(sys.argv)>1 else 'Rainout-Field-Guide.pdf'
fonts=Path(os.environ.get('WINDIR','C:/Windows'))/'Fonts'
normal,bold='Helvetica','Helvetica-Bold'
if (fonts/'segoeui.ttf').exists():
    normal,bold='UI','Strong'
    pdfmetrics.registerFont(TTFont(normal,str(fonts/'segoeui.ttf')))
    pdfmetrics.registerFont(TTFont(bold,str(fonts/'segoeuib.ttf')))
c=canvas.Canvas(outfile,pagesize=(612,792))
c.setTitle('Rainout | Cascadia Cup field guide and pilot plan')
c.setAuthor('Rainout')
ink='#12243e'; sub='#415973'; blue='#2056cc'; mint='#027259'; edge='#dbe4f0'; light='#edf4ff'; amber='#9C580F'
def txt(x,y,s,size=11,font=None,color=ink,right=False):
    c.setFillColor(HexColor(color))
    c.setFont(font or normal,size)
    (c.drawRightString if right else c.drawString)(x,792-y,s)
def rect(x,y,w,h,color,r=0):
    c.setFillColor(HexColor(color)); c.roundRect(x,792-y-h,w,h,r,fill=1,stroke=0)
def para(y,s,x=42,width=528,size=11.4,color=sub,line=16.8,font=None):
    for text in simpleSplit(s,font or normal,size,width):
        txt(x,y,text,size,font,color); y+=line
    return y
def header(p,section,title,lead):
    rect(0,0,612,60,ink)
    for k in range(3):
        c.setStrokeColor(HexColor('#6bd8fd'));c.setLineWidth(3.6);c.line(42+k*7,753,49+k*7,770)
    txt(72,37,'Rainout',18,bold,'#ffffff')
    txt(570,35,section.upper(),10,bold,'#c0d8f5',True)
    txt(42,112,title,26,bold)
    para(139,lead,size=12.3,line=18.4)
    rect(42,748,528,1,edge)
    txt(42,769,'CASCADIA CUP     /     FICTIONAL WEEKEND     /     JUNE 12–13, 2027',8.6,bold,sub)
    txt(570,769,str(p)+'    /    8',9,bold,blue,True)
def h(y,title):
    txt(42,y,title,14,bold)
def step(y,n,title,body):
    rect(42,y-15,28,28,light,7)
    txt(52,y+3,str(n),11,bold,blue)
    txt(83,y,title,12.8,bold)
    para(y+20,body,83,480,11.1)
def note(y,title,s,h=80):
    rect(42,y,528,h,'#e6f6f0',9)
    txt(56,y+21,title,11.4,bold,mint)
    para(y+40,s,56,500,10.8,ink,15.3)
def table(y,headers,rows,xs,rh=34):
    rect(42,y,528,29,ink,5)
    for i,label in enumerate(headers):
        txt(xs[i],y+19,label,9.8,bold,'#ffffff',i!=0)
    for j,row in enumerate(rows):
        top=y+29+j*rh
        rect(42,top,528,rh,'#f0f5fd' if j==0 else '#f9fbfd' if j%2 else '#f4f7fa')
        for i,text in enumerate(row):
            txt(xs[i],top+rh*.61,text,10.6,bold if i==0 else normal,blue if j==0 else ink,i!=0)
    return y+29+rh*len(rows)
def link(x,y,label,url):
    w=pdfmetrics.stringWidth(label,normal,10.6)
    txt(x,y,label,10.6,normal,blue);c.linkURL(url,(x,792-y-3,x+w,792-y+11),relative=0,thickness=0)
    rect(x,y+2,w,.5,blue)

header(1,'Organizer onboarding','Run the weekend from one board','Start with the 48-team Cascadia Cup or build another Saturday–Sunday event. Pick one person to manage changes in a single browser.')
for i,(val,label) in enumerate([('108','matches'),('6','divisions'),('2','parks'),('18','officials')]):
    x=42+i*133
    rect(x,184,128,70,light,8);txt(x+13,216,val,22,bold,blue);txt(x+13,239,label,11,normal,sub)
step(296,1,'Set the ground rules','Open Cascadia Cup in the top bar. Review the Saturday and Sunday hours for each field and referee, venue limits, team names, coaches and deadline. Give shared coaches identical names. Save & check preserves feasible assignments.')
step(395,2,'Review the draw','The two pools in each division play three rounds. The top two in each pool enter the championship bracket. The other two enter consolation. Each unresolved game reserves time for everyone who could play.')
step(495,3,'Protect commitments','Select a match to lock its current kickoff, field and official. Record result also locks it. Drag to a field or edit the time directly. Review warnings and choose a legal suggestion or an available swap. Undo reverses the last change.')
step(594,4,'Prepare the field desk','Open Teams and Referees for individual schedules. Use Brackets to check standings and print the draw. Exports provides printable sheets, calendar snapshots, CSV files and editable drafts. Review each revision before sharing it yourself.')
note(667,'Keep a copy','The active board stays in this browser. Print or export before changing devices or clearing browser data. The app does not contact anyone or edit calendars.',69)
c.showPage()
header(2,'Commercial demonstration','An hour of rain at Cedar Park','At 11 AM on Saturday, three fields become unavailable until noon. Which matters more to the organizer today, fewer changed games or a shorter wait?')
h(200,'A five-minute demonstration')
para(223,'Start with the clean Cascadia Cup. Click No conflicts to confirm 108 assignments. Select Reschedule, keep Weather delay, Cedar Park and Saturday, then choose Compare plans. All three options finish Sunday at 4:15 PM.')
table(284,['Plan','Changed','Longest delay','Ref changes','Rest score'],[
 ['Least disruption','6','360 min','2','64.3 / 100'],
 ['Shorter delays','48','45 min','0','63.3 / 100'],
 ['Alternate layout','24','60 min','8','64.3 / 100']],[54,244,352,453,555])
h(448,'Let the buyer choose')
para(470,'Ask which promise they would protect. If most families have arranged travel, select the six-change plan and inspect the waits. If nobody can wait six hours, select Shorter delays. Try the alternate layout if one hour is acceptable.')
para(537,'Click Simulate. Compare the previous gray strips with the revised games. Drag the time control past noon and inspect the affected fields. Return to plans, apply one, then open Exports and review a team-specific draft.')
h(616,'Close the loop')
para(637,'Use Undo on Schedule. Open the question mark, select Fill demo pool scores and check both brackets. These results are fictional. Reset from tournament settings before the next demonstration.')
note(694,'Ask the director','“What would you need to see before trusting this change on a real Saturday?”',46)
c.showPage()
header(3,'Evidence & limits','64 disruption drills','Each repeatable scenario combines a primary incident with another field closure and one or two future locks. The starting board is identical across methods.')
h(197,'Every match must pass the independent validator')
table(216,['Method','Solved','Median','p95 time','Mean changes*'],[
 ['Rainout recovery','64 of 64','46.47 ms','72.27 ms','5.59'],
 ['Greedy repair','46 of 64','1.54 ms','3.26 ms','5.59'],
 ['Sequential rebuild','63 of 64','4.19 ms','6.38 ms','73.67']],[54,234,327,428,555])
para(370,'* Means use the same 46 cases solved by all three methods. One match counts once if its start, field or official changes. Timings cover the algorithm on one Windows ARM64 machine with Node 22.17.1. Browser rendering and network time are excluded.',size=10.3,line=15)
h(440,'What the comparison tells us')
para(463,'Recovery produced 190 valid alternatives. It solved 18 more scenarios than greedy repair, with the same average number of changes on common successes. It reassigned fewer officials on those cases, averaging 3.02 versus 5.24.')
para(530,'Sequential rebuilding was quicker and shifted fewer total kickoff minutes on average. It moved many more assignments. Rainout trades additional search time for a choice of plans that can protect commitments.')
h(609,'How to read the rest score')
para(630,'Each same-day break earns half credit at the minimum rest and full credit at twice the minimum, after travel. The mean team score counts for 75% and the lowest team score counts for 25%. This is a planning preference.')
note(675,'Scope of evidence','These are synthetic variations on one weekend. Four extra impossible controls were rejected. The search has a fixed budget and cannot certify global optimality.',65)
c.showPage()
header(4,'Commercial research','Where Rainout could compete','Focus on directors of 24–64-team outdoor youth events who already have registration software. Test whether a separate recovery tool earns a place at their field desk.')
h(193,'What organizers can already buy')
def vendor(y,name,body,links):
    txt(42,y,name,12.1,bold,blue)
    para(y+19,body,42,528,11.1,line=16)
    x=42
    for label,url in links:
        link(x,y+57,label,url)
        x+=pdfmetrics.stringWidth(label,normal,10.6)+21
vendor(220,'Exposure Events','Scheduling costs $2 per visible team, or $96 for 48 before credits. Its product covers shared coaches, timing limits, a drag-and-drop grid and schedule revision alerts.',[('Soccer pricing','https://soccer.exposureevents.com/pricing'),('Feature list','https://soccer.exposureevents.com/features')])
vendor(305,'Tournify','The World Class tier lists €40 per event for up to 60 teams. It offers mixed formats, automatic scheduling, manual moves and referee assignment. New prices are announced for January 2027.',[('Event pricing','https://tournifyapp.com/en/pricing'),('Feature list','https://tournifyapp.com/en/features')])
vendor(390,'Avario Scheduler','Avario describes rainout rescheduling options and website updates for soccer. Its tournament offering also covers cancellation workflows. Treat rain recovery itself as an existing category.',[('Soccer scheduling','https://www.avarioschedule.com/soccer'),('Tournament features','https://www.avarioschedule.com/copy-of-leagues-tournaments-2')])
h(490,'Per-tournament prices to test')
para(512,'Test $49 for a single-venue day, $99 for a two-park weekend and $199 for the same weekend with a guided rehearsal. These are experimental US dollar offers. The guided service would require staff time.')
para(579,'At $99 the 48-team cost is $2.06 per team. At an assumed $35 per organizer hour, the purchase would need to save about 2.8 hours if time were the only benefit. Measure time saved and the cost of avoidable reassignments separately.')
note(651,'Positioning to test','Show exactly who moves, the worst wait and which promises survive a closure. Ask buyers to compare this workflow with their current software. Public vendor pages reviewed December 19, 2026. Prices can change.',82)
c.showPage()
header(5,'Customer validation plan','Test trust before selling','A proposed four-week study for an organizer-led product. No interviews, purchases, pilot commitments or field trials have taken place.')
step(204,1,'Week 1  ·  Understand the last disruption','Recruit 12 adult directors across independent clubs and multi-venue operators after approval. Ask them to reconstruct their last interruption, who chose the new schedule, what they changed and how they discovered errors. Ask who controls the budget.')
step(311,2,'Week 2  ·  Run a matched exercise','Have eight directors solve two comparable fictional closures with Rainout and their current method. Alternate tool order and scenario order. Start timing at the incident brief. Stop at the first complete schedule and ready-to-review message.')
step(419,3,'Week 3  ·  Measure the decision','Record median paired time saved, validator failures, worst delay, moves, manual edits, and the number who can explain why they chose a plan. Ask what they would change before applying it. Capture failure reasons even when the schedule is legal.')
step(527,4,'Week 4  ·  Test a purchase decision','Show one price first, alternating $79 and $119 for the same weekend package. Ask for a budget-owner introduction or a dated pilot request. Separate interest from willingness to commit. Probe the $49 and guided $199 options only afterward.')
note(618,'Proposed go / revise gate','Continue if six of eight finish unaided, median paired time improves at least 30%, every applied plan validates and three buyers request a dated pilot at $99 or above. Otherwise revise the most frequent failure and repeat the exercise.',82)
para(720,'Use fictional schedules. Keep only consented, anonymized notes. The small sample is directional.',size=10.3)
c.showPage()
# Print-ready examples use the actual fixture IDs and a separately scored
# simulation of the clean Saturday board. The closure exercise is independent.
import json
data=json.loads(Path('examples/field-sheets.json').read_text(encoding='utf8'))
games=data['fixtures']
def line(x1,y1,x2,y2,color=edge,width=1):
    c.setLineWidth(width); c.setStrokeColor(HexColor(color));c.line(x1,792-y1,x2,792-y2)
def fieldrow(a,y,team=None):
    rect(42,y,528,62,'#f2f6fc',6)
    txt(55,y+25,a['at'],11.2,bold,blue)
    txt(55,y+43,'Ends '+a['end'],10,normal,sub)
    opp=a['away'] if team==a['home'] else a['home']
    title='vs '+opp if team else a['home']+' vs '+a['away']
    txt(169,y+25,title,11.7,bold)
    txt(169,y+43,a['division']+'   /   '+a['id']+'   /   '+a['stage'],10,normal,sub)
    txt(555,y+25,a['venue']+' • '+a['field'],10.2,bold,ink,True)
    if team:
        txt(555,y+43,'Referee   '+a['ref'],9.8,normal,sub,True)
    else:
        txt(555,y+43,'Score   _____   :   _____',9.8,normal,sub,True)
header(6,'Sample team sheet','Cedar Foxes   /   U10','Pool A     •     Coach Mo Blake     •     Saturday, June 12     •     Pacific time')
h(205,'Confirmed pool matches')
selected=[a for a in games if 'Cedar Foxes' in [a['home'],a['away']] and a['stage']=='Pool']
assert len(selected)==3
for i,a in enumerate(selected):fieldrow(a,226+i*71,'Cedar Foxes')
h(482,'Sunday depends on the standings')
para(507,'First and second place in each pool qualify for the championship. Third and fourth place enter consolation. Check the bracket after both pools finish. The team calendar includes only confirmed matches.')
h(597,'Field desk notes')
for i in range(3):line(42,621+i*26,570,621+i*26)
note(692,'Original schedule','The separate Cedar Park weather exercise would move G025 to 5 PM.',47)
c.showPage()
header(7,'Sample referee sheet','Avery Chen   /   Assignments','Six matches     •     270 minutes on field     •     Pacific time     •     Original schedule')
h(190,'Saturday, June 12')
selected=[a for a in games if a['ref']=='Avery Chen']
assert len(selected)==6
for i,a in enumerate(selected):fieldrow(a,207+i*68+(36 if i>3 else 0))
h(500,'Sunday, June 13')
note(674,'Sunday lineups use simulated results','The assignments match the original draw. The opponents shown for Sunday come from fictional Saturday results and are printed here for rehearsal.',64)
c.showPage()
header(8,'Sample bracket sheet','U10   /   Sunday finals','Sunday, June 13 at Cedar Park     •     Pacific time     •     Simulated Saturday scores')
for i,pool in enumerate(data['pools']):
    x=42+i*270
    rect(x,175,258,27,ink,5)
    txt(x+10,193,'Pool '+('A' if i==0 else 'B'),11,bold,'#ffffff')
    for dx,k in [(156,'W-D-L'),(201,'GD'),(245,'Pts')]:txt(x+dx,193,k,9,bold,'#ffffff',True)
    for j,r in enumerate(pool):
        yy=202+j*22
        rect(x,yy,258,22,light if j<2 else '#f4f6f9')
        txt(x+10,yy+15,str(j+1)+'   '+r['name'],10,bold)
        for dx,v in [(156,'-'.join(str(r[k]) for k in ('wins','draws','losses'))),(201,r['gf']-r['ga']),(245,r['points'])]:
            txt(x+dx,yy+15,str(v),10,normal,sub,True)
def slot(a,x,y,final=False):
    rect(x,y,225,71,light if final else '#f1f5fa',6)
    txt(x+11,y+17,a['id']+'   /   '+a['at'][4:]+'   /   '+a['field'],9.9,bold,blue)
    for i,team in enumerate([a['home'],a['away']]):
        txt(x+11,y+38+i*19,team,11.2,bold)
        line(x+184,y+39+i*19,x+211,y+39+i*19,sub,.7)
g={a['id']:a for a in games}
for y,name,ids in [(337,'Championship',['G073','G074','G077']),(548,'Consolation',['G075','G076','G078'])]:
    h(y,name)
    txt(345,y,'Final',12,bold,blue)
    for j in range(2):
        a=g[ids[j]]
        assert a['venue']=='Cedar Park'
        slot(a,42,y+14+j*80)
        line(267,y+49+j*80,306,y+49+j*80,'#8ca6c9',1.3)
    line(306,y+49,306,y+129,'#8ca6c9',1.3)
    line(306,y+89,345,y+89,'#8ca6c9',1.3)
    slot(g[ids[2]],345,y+54,True)
c.showPage()
c.save()


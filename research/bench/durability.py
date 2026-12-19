"""kill -9 a writer that acknowledges each committed verification; compare acknowledged with stored. SQLite WAL, synchronous=FULL."""
import subprocess, sys, os, time, sqlite3, signal, json, tempfile
from pathlib import Path
W='''
import sqlite3,sys
c=sqlite3.connect(sys.argv[1]);c.execute("pragma journal_mode=wal");c.execute("pragma synchronous=full");c.execute("create table if not exists v(id integer primary key)")
i=(c.execute("select max(id) from v").fetchone()[0] or 0)
while True:
    i+=1;c.execute("insert into v values(?)",(i,));c.commit();sys.stdout.write(f"{i}\\n");sys.stdout.flush()
'''
db=tempfile.mktemp(suffix=".db"); last=0; R=[]
for k in range(20):
    p=subprocess.Popen([sys.executable,"-c",W,db],stdout=subprocess.PIPE,text=True); t=time.time()
    while time.time()-t<.3+.02*k: last=int(p.stdout.readline())
    p.send_signal(signal.SIGKILL); rest=p.stdout.read().split("\n")[:-1]; last=int(rest[-1]) if rest else last
    n,m=sqlite3.connect(db).execute("select count(*),max(id) from v").fetchone(); ic=sqlite3.connect(db).execute("pragma integrity_check").fetchone()[0]
    R.append((last,m,n,ic))
rep=dict(note=__doc__+" Process kill only: power loss and OS crash NOT tested.",kills=20,acknowledged=last,lost=sum(1 for a,m,n,_ in R if m<a),gaps=sum(1 for a,m,n,_ in R if n!=m),integrity_ok=all(x[3]=="ok" for x in R))
json.dump(rep,open(Path(__file__).resolve().parents[1]/"results/durability.json","w"),indent=1); print(rep)

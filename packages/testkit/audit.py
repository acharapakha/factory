import re,subprocess,pathlib
def git(*a):return subprocess.check_output(['git',*a]).decode()
ds=['packages/'+x for x in ['connectors','platform','testkit']]
def names(s):return re.findall(r'\b(?:test|it)(?:\.\w+)?\(\s*["`\x27](.*?)["`\x27]\s*,',s)
old={p:names(git('show','HEAD:'+p)) for p in git('ls-tree','-r','--name-only','HEAD',*ds).splitlines() if p.endswith('.test.ts')}
new={str(p):names(p.read_text()) for d in ds for p in pathlib.Path(d).rglob('*.test.ts') if 'node_modules' not in str(p)}
lost=[(p,n) for p in old for n in old[p] if n not in new.get(p,[])]
print(sum(map(len,old.values())),sum(map(len,new.values())),len(lost))
for i,(p,n) in enumerate(lost):
 if i==0 or lost[i-1][0]!=p:print(p.split('/')[2],p.split('/')[-1])
 print(i,n)

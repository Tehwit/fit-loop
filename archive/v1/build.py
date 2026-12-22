s=open('app.html').read(); c=open('core.js').read()
s=s.replace('/*CORE*/', c.replace("if (typeof module !== 'undefined') module.exports = BF;",""))
open('index.html','w').write(s)

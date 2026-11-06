---
typerion: 1
title: 'Data cell problems'
summary: 'Values that do not fit, keys that repeat, and headers that cannot name a column.'
---

```csv {#stars key=name types="mass:number" set="spectrum"}
name,mass,catalogue,spectrum,2bad,mass
Rigel,heavy,HD 34085,B,x,1
Rigel,21,34085,B,x,1
,18,HD 39801,M,x,1
```

```csv {#bands key=band types="band:number seen:date colour:text" set="absent"}
band,seen,colour
a1,2024-02-30,red
```

```csv {#letters set="letter"}
letter
a
b
c
d
e
f
g
h
i
j
k
l
m
n
o
p
q
r
s
t
u
```

```csv {#ranks key=_2nd}
_2nd
first
```

---
typerion: 1
title: Column names
---

```csv {#data key=% set="% first%20name a%3Ab %25 %2520 %22quoted%22 back%60tick brace%7Dname two%0Alines %F0%9F%98%80" types="%:text first%20name:text a%3Ab:text %25:text %2520:text %22quoted%22:text back%60tick:text brace%7Dname:text two%0Alines:text %F0%9F%98%80:text" read="code output"}
"","first name","a:b","%","%20","""quoted""","back`tick","brace}name","two
lines","😀"
v,v,v,v,v,v,v,v,v,v
```

```sql {#query columns="%:text? first%20name:text a%3Ab:text %25:text %2520:text %22quoted%22:text back%60tick:text brace%7Dname:text two%0Alines:text %F0%9F%98%80:text"}
select 1
```

```r {#fit shares="first%20name:number a%3Ab:number %25:number %2520:number %22quoted%22:number back%60tick:number brace%7Dname:number two%0Alines:number %F0%9F%98%80:number"}
value <- 1
```

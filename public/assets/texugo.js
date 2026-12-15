(()=>{function pt(B,n=document){let ee=n.querySelector(B);if(!ee)throw new Error(`texugo: elemento n\xE3o encontrado: ${B}`);return ee}function bt(B,n=document){return Array.from(n.querySelectorAll(B))}function yt(){let B=pt("[data-texugo-canvas]"),n=B.getContext("2d");if(!n)return;let ee={idle:`    /\\  /\\
   (  \\/  )
  .--------.
  |  o  o  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,blink:`    /\\  /\\
   (  \\/  )
  .--------.
  |  -  -  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,runA:`    /\\  /\\
   (  \\/  )__
  .--------.  \\
  |  >  >  |   |
  |__/  \\__|  /
   /|    |\\ /
  //      \\\\`,runB:`    /\\  /\\
   (  \\/  )__
  .--------.  \\
  |  >  >  |   |
  |__/  \\__|  /
   \\\\    //
   /|    |\\`,jump:`    /\\  /\\
   (  \\/  )__
  .--------.  \\
  |  ^  ^  |   |
  |__/  \\__|  /
    \\    /`,fall:`    /\\  /\\
   (  \\/  )__
  .--------.  \\
  |  o  o  |   |
  |__/  \\__|  /
   /|    |\\
  //      \\\\`,land:`    /\\  /\\
   (  \\/  )
  .--------.
  |  >  <  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,flee:`    /\\  /\\
   (  \\/  )
  .--------.
  |  O  O  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,lookL:`    /\\  /\\
   (  \\/  )
  .--------.
  | o   o  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,lookR:`    /\\  /\\
   (  \\/  )
  .--------.
  |  o   o |
  |__/  \\__|
   /|    |\\
  (_|    |_)`,idle2:`    /\\  /\\
   (  \\/  )
  .--------.
  |  o  o  |
  |__/  \\__|
   /|    |\\
   (_|  |_)`,sleep:`    /\\  /\\
   (  \\/  )
  .--------.
  |  -  -  |
  |__/  \\__|
   \\______/`,giveup:`    /\\  /\\
   (  \\/  )
  .--------.
  |  x  x  |
  |__/  \\__|
   /|    |\\
  (_|    |_)`},ue={};for(let e of Object.keys(ee))ue[e]=ee[e].split(`
`);let Me=[{name:"Cl\xE1ssico",rpg:"Aprendiz",dark:"#E8B45A",darkBack:"#7A4A12",light:"#3A1B6B",lightBack:"#9B7BE0",eye:"o",mark:"",speed:1,flip:.8,move:"hop",dodge:"web"},{name:"Ninja",rpg:"Ladino",dark:"#FF6B5E",darkBack:"#7A1F1A",light:"#8B1E3F",lightBack:"#D66B8E",eye:">",mark:"=~=~=",speed:1.3,flip:1,move:"hop",dodge:"web"},{name:"\xD3culos",rpg:"Mago",dark:"#6FD0FF",darkBack:"#1F4E6B",light:"#1F5FBF",lightBack:"#7FA8E8",eye:"@",mark:" /^\\ ",speed:1,flip:0,move:"teleport",dodge:"teleport"},{name:"Chefe",rpg:"Rei",dark:"#FFD166",darkBack:"#7A5A12",light:"#6B4A00",lightBack:"#B8973F",eye:"o",mark:"\\/^\\/",speed:.82,flip:.25,move:"heavy",dodge:"stubborn"},{name:"Estrela",rpg:"Bardo",dark:"#C792EA",darkBack:"#4B2A6B",light:"#5B2A86",lightBack:"#A27BD6",eye:"*",mark:"  *  ",speed:1.05,flip:1,move:"spin",dodge:"web"},{name:"Fa\xEDsca",rpg:"Assassino",dark:"#7CF5C4",darkBack:"#1F5E4A",light:"#0F766E",lightBack:"#5FB8AE",eye:"^",mark:" /!\\ ",speed:1.45,flip:.5,move:"zig",dodge:"double"},{name:"Fofo",rpg:"Alde\xE3o",dark:"#FF9AC1",darkBack:"#7A2A4A",light:"#9D174D",lightBack:"#DE7BA3",eye:"u",mark:" <3  ",speed:.72,flip:0,move:"lazy",dodge:"giveup"}],ot=["o","@","*","^",">","u","x","~","0","+"],rt=["","=~=~="," /^\\ ","\\/^\\/","  *  "," /!\\ "," <3  "," /\\_/\\ "," ____ ","  ___ "," (o) ","  __  "," \\__/ ","  ^  "],st=[["Mago","Capuz","teleport","teleport"],["Ninja","Ladino","hop","web"],["Rei","Coroa","heavy","stubborn"],["Bardo","Estrela","spin","web"],["Feiticeiro","Cajado","teleport","web"],["Assassino","Fa\xEDsca","zig","double"],["Alde\xE3o","Fofo","lazy","giveup"],["Cavaleiro","Elmo","heavy","stubborn"],["Poeta","Boina","spin","web"],["Ferreiro","Bigorna","heavy","web"],["Curioso","Bon\xE9","hop","teleport"],["Malandro","\xD3culos","zig","giveup"],["Guardi\xE3o","Escudo","hop","stubborn"],["Viajante","Mochila","hop","web"]],ct=e=>{let a=e>>>0||1;return()=>(a=a*1664525+1013904223>>>0)/4294967296},C=Me[0],Oe=e=>{if(e<Me.length)return Me[e];let a=ct(e*2654435761),i=m=>m[Math.floor(a()*m.length)],x=i(st);return{name:x[1],rpg:x[0],dark:"#E8B45A",darkBack:"#7A4A12",light:"#3A1B6B",lightBack:"#9B7BE0",eye:i(ot),mark:i(rt),speed:.8+a()*.45,flip:.25+a()*.7,move:x[2],dodge:x[3]}},xt=()=>{let e=C.move;return e==="lazy"?A(1500,2600):e==="zig"?A(170,420):e==="heavy"?A(750,1350):A(380,900)},ke=parseInt(B.dataset.texugoVariant??"",10),Ae=!Number.isNaN(ke)&&ke>=0,Ye=(B.dataset.texugoVariants??"").split(",").map(e=>parseInt(e,10)).filter(e=>!Number.isNaN(e)&&e>=0&&e<=999999).slice(0,7),te=Ae?[Math.max(0,ke)]:Ye.length?Ye:[0,1,2,3,4,5,6],dt=!Ae&&te.length>1,Ie=Math.max(0,Math.min(.95,parseFloat(B.dataset.texugoAppear??"0")||0)),qe=0,j=te[0];C=Oe(j);let Be=Ae?Ie<=0:!0,ut=matchMedia("(prefers-reduced-motion: reduce)").matches,u=(e,a,i)=>Math.max(a,Math.min(i,e)),A=(e,a)=>e+Math.random()*(a-e),Ue=15,ne=1,d=0,E=0,D=11.5,le=7,z=12,K="#E8B45A",$e="#7A4A12",Ge="rgba(0,0,0,.5)",Ee="#FFB020",We="rgba(5,6,10,0.5)",me=ue,Se=()=>{let e=["light","paper","bloom","mint"].includes(document.documentElement.dataset.theme);K=e?"#3A1B6B":"#E8B45A",$e=e?"#9B7BE0":"#7A4A12",Ee=K,Ge=e?"rgba(40,25,70,.28)":"rgba(0,0,0,.5)",We=e?"rgba(247,243,234,0.6)":"rgba(5,6,10,0.5)"},Ke=e=>{j=Math.max(0,e),C=Oe(j);let a=C,i={};for(let x of Object.keys(ue)){let m=ue[x].map(p=>p.replace(/o/g,a.eye));a.mark&&(m=["  "+a.mark+"  ",...m]),i[x]=m}me=i,Se()};Ke(j),Se(),new MutationObserver(Se).observe(document.documentElement,{attributes:!0,attributeFilter:["data-theme"]});let ae=(e,a)=>`${e} ${a}px "JetBrains Mono", ui-monospace, Menlo, monospace`;ne=Math.min(window.devicePixelRatio||1,1.5),d=window.innerWidth,E=window.innerHeight,B.width=Math.round(d*ne),B.height=Math.round(E*ne),n.setTransform(ne,0,0,ne,0,0),D=d<640?9.5:11.5,n.font=ae(700,D),le=n.measureText("M").width||D*.62,z=D*1.04;let I=()=>E-(d<640?12:20),X=()=>d-Math.min(150,d*.24),Te=(e,a,i,x,m)=>{let p=me[e]??me.idle,w=m.scale??1,f=(m.sx??1)*w,N=(m.sy??1)*w;n.save(),n.translate(a,i),m.angle&&n.rotate(m.angle),n.scale(x*f,N),n.font=ae(700,D),n.textAlign="left",n.textBaseline="alphabetic";let G=-(Ue*le)/2;for(let P=0;P<2;P+=1){let ve=P===0?le*.34:0;n.fillStyle=P===0?$e:K,n.globalAlpha=(m.alpha??1)*(P===0?.6:1);for(let Z=0;Z<p.length;Z+=1)n.fillText(p[Z],G+ve,-((p.length-1-Z)*z)-z*.15+ve)}n.restore()},Xe=(e,a,i,x)=>{let m=u(i/(d<640?280:360),0,1);n.save(),n.globalAlpha=(1-m*.72)*x,n.fillStyle=Ge,n.beginPath(),n.ellipse(e,a+3,Ue*le*.42*(1-m*.45),6.5*(1-m*.4),0,0,6.2832),n.fill(),n.restore()};if(ut){let e=()=>{n.clearRect(0,0,d,E);let a=X(),i=I();Xe(a,i,0,1),Te("idle",a,i,1,{})};e(),window.addEventListener("resize",e,{passive:!0});return}let ie=[],S=(e,a,i,x)=>{let m=Math.min(e,6);for(let p=0;p<m;p+=1){let w=["*",".","'","`","\xB7","+"][Math.floor(Math.random()*6)];ie.push({x:a+A(-18,18),y:i-A(0,4),vx:A(-1,1)*x,vy:-A(.25,1)*x*.7,life:0,max:A(.35,.72),ch:w})}},fe=2300,mt=bt("main h1, main h2, main h3, main p, main li, main blockquote, main figure, main svg, main .hero-glyph, main .btn, main .hero-link, main details, .agent-launch, main [class*='card'], main [class*='panel'], main [class*='cover'], .site-footer"),J=e=>({el:null,x:u(e,60,d-60),y:I()}),ft=e=>{let a=e.getBoundingClientRect();return a.width<40||a.height<=0||a.top<88||a.top>E-122?null:{x:u(a.left+a.width/2,a.left+22,a.right-22),y:a.top+1}},l=X(),o=I(),_=0,b=0,h=!0,v=1,g=J(X()),s=null,c="ground",he=0,H=null,Re=0,Fe=0,O=performance.now()+420,Ce=0,Le=0,ge=window.scrollY,oe=0,we=0,Pe=0,pe=!1,M=null,be=(e,a)=>{let i=null;for(let m of mt){if(m===g.el)continue;let p=ft(m);if(!p)continue;let w=Math.abs(p.x-l),f=p.y-o,N=w+Math.abs(f)*1.1+Math.abs(p.y-E*.46);if(a!==void 0&&(N=w*.55+Math.abs(p.y-a)),e!==null&&(N=-Math.abs(p.x-e)*2.2+Math.abs(p.y-E*.5)*.4),w<70&&Math.abs(f)<50&&(N+=240),e===null&&R>-9e3){let G=Math.hypot(p.x-R,p.y-64-ce),P=tt()+22;G<P&&(N+=(P-G)*7)}(!i||N<i.score)&&(i={el:m,x:p.x,y:p.y,score:N})}if(i)return{el:i.el,x:i.x,y:i.y};let x=e!==null?l>=e?d-110:110:l>d/2?d*.22:d*.78;return J(x)},q=1,L=0,Je=0,Qe=0,re=0,se=0,U=performance.now(),Ze=0,Y=-1e4,ye=-1e4,et=-1e9,R=-1e4,ce=-1e4,tt=()=>d<640?142:182,nt=!1;try{nt=sessionStorage.getItem("7badger-texugo-intro")==="1"}catch{}let T=!nt;if(T)try{sessionStorage.setItem("7badger-texugo-intro","1")}catch{}let ze=0,V=0,Ve=0,Ne=!1,de=!1;T&&(l=d/2,o=-140,v=1,h=!1,_=0,b=0);let Q=0,xe=!0,He=performance.now(),$=(e,a)=>{B.dataset[e]!==a&&(B.dataset[e]=a)},_e=e=>{if(!xe){Q=0;return}let a=Math.min(.033,Math.max(.001,(e-He)/1e3));if(He=e,!Be){n.clearRect(0,0,d,E),Q=requestAnimationFrame(_e);return}let i=I(),x=e/1e3;Y>-9e3&&(R<-9e3&&(R=Y,ce=ye),R+=(Y-R)*.28,ce+=(ye-ce)*.28);let m=0,p=0,w=0;if(T){ze||(ze=e);let r=(e-ze)/1e3;if(w=u(r/.5,0,1),p=u((r-.05)/.55,0,1),V===0)r>=.58&&(V=1,l=d/2,o=-150,b=0,_=0,h=!1,v=1);else if(V===1){if(b+=fe*a,o+=b*a,o>=i){let t=Math.abs(b);o=i,b=0,h=!0,V=2,Ve=r,L+=u(t*.0015,.35,2.2),re=e+170,S(Math.min(10,3+Math.floor(t/200)),l,i,Math.min(130,t/8))}}else{let t=r-Ve;t<.3?v=-1:t<.6&&(v=1),t>.95&&!Ne&&(Ne=!0,b=-470,h=!1,L-=1.8,S(4,l,i,70)),Ne&&!h&&!de&&(b+=fe*a,o+=b*a,o>=i&&(o=i,b=0,h=!0,L+=1.2,re=e+150,S(3,l,i,70))),t>1.4&&h&&!de&&(de=!0,v=1,S(5,l,i,85)),de&&(l=Math.min(X(),l+680*a),_=0,b=0,o=i,h=!0,(l>=X()-.5||t>2.3)&&(T=!1,l=X(),g=J(l),g.y=i,s=null,c="ground",O=e+500,U=e))}m=V>=2?1-u((r-Ve-1.3)/.65,0,1):1}else{if(h&&c==="ground"){let r=!0;if(g.el){let t=g.el.getBoundingClientRect();g.y=t.top+1,o=g.y,l=u(l,t.left+18,t.right-18),r=t.top>=78&&t.top<=E-108}else g.y=i,o=i;if(r||(O=0),!g.el&&c==="ground"&&!s&&(O=Math.min(O,e+250)),!s&&e>O)if(C.move==="lazy"&&A(0,1)<.4)O=e+A(700,1400);else{let t=Ce>22?u(o+(Le>0?-150:150),E*.2,E*.72):void 0;s=be(null,t),v=s.x>=l?1:-1,c="dash",Fe=e+u(Math.abs(s.x-l)*.3,60,150),Ce=0,Le=0}}if(c!=="web"&&c!=="blink"&&e-et>680&&R>-9e3&&e>Re){let r=o-me.idle.length*z/2;if(Math.hypot(R-l,ce-r)<tt()){let t=C;if(t.dodge==="web"||h){et=e,U=e;let y=l>=R?1:-1;if(t.dodge==="giveup"){if(Re=e+2400,se=e+350,s=null,M=null,_=0,b=0,c="ground",h=!0,g.el){let k=g.el.getBoundingClientRect();g.y=k.top+1,o=g.y}else g=J(l),o=I();S(4,l,o,52)}else if(t.dodge==="teleport")s=be(R),v=s.x>=l?1:-1,c="blink",he=e,H=s,s=null,h=!1,_=0,b=0,S(4,l,o,60),se=e+380;else if(t.dodge==="web"){let k=Math.max(46,o-A(180,240)),F=u(l+y*A(110,210),60,d-60),W=l,at=o-38;M={ax:F,ay:k,a0:Math.atan2(at-k,W-F),R:Math.hypot(W-F,at-k),dir:y,t0:e},c="web",h=!1,s=null,se=e+700,v=y,L-=1.2,S(3,l,o,60)}else{if(s=be(R),v=s.x>=l?1:-1,g.el){let k=g.el.getBoundingClientRect();l=u(l,k.left+18,k.right-18)}c="dash",Fe=e+24,se=e+380,S(4,l,o,70)}}}}if(c==="blink"&&H){let r=u((e-he)/260,0,1);if(r>=.5&&(l=H.x,o=H.y),r>=1){if(H.el){let t=H.el.getBoundingClientRect();l=u(l,t.left+18,t.right-18),g={el:H.el,x:l,y:t.top+1},o=g.y}else g=J(l),o=I();H=null,h=!0,c="ground",L+=1.5,re=e+130,S(7,l,o,76),O=Number.MAX_SAFE_INTEGER}}else if(M&&c==="web"){let r=u((e-M.t0)/680,0,1),t=M.a0+M.dir*2.05*r,y=u(M.ax+Math.cos(t)*M.R,50,d-50),k=M.ay+Math.sin(t)*M.R+38;if(_=(y-l)/Math.max(a,.001),b=(k-o)/Math.max(a,.001),l=y,o=Math.min(k,I()),v=M.dir,r>=1){let F=M.dir;M=null,_=u(_,-620,620),b=-300,s=be(R),h=!1,c="air",pe=!0,we=e,Pe=460,U=e}}else if(h&&c==="dash"&&s){let r=s.x>=l?1:-1,t=C;if(v=r,_=r*400*t.speed,l+=_*a,g.el){let y=g.el.getBoundingClientRect();l=u(l,y.left+16,y.right-16)}if(o=g.y,e>=Fe||Math.abs(s.x-l)<26)if(t.move==="teleport")c="blink",he=e,H=s,s=null,h=!1,_=0,b=0,L-=1,S(4,l,o,60);else{let y=Math.hypot(s.x-l,s.y-o),k=520*t.speed*(t.move==="heavy"?.8:t.move==="zig"?1.18:t.move==="spin"?1.02:1),F=u(y/k,.42,t.move==="spin"?1.05:t.move==="heavy"?.98:.82);_=(s.x-l)/F,b=(s.y-o-.5*fe*F*F)/F,h=!1,c="air",L-=t.move==="heavy"?2.2:1.7,S(t.move==="heavy"?7:4,l,o,t.move==="heavy"?95:72),we=e,Pe=F*1e3,pe=t.move==="spin"||Math.abs(s.x-l)>230&&A(0,1)<t.flip}}else if(c==="air"||!h){b+=fe*a,_*=1-.12*a,l+=_*a,o+=b*a,v=_<-30?-1:_>30?1:v;let r=i;if(s)if(s.el){let t=s.el.getBoundingClientRect();t.top>=70&&t.top<=E-60?(s.y=t.top+1,r=s.y):s=null}else r=i;if(b>0&&o>=r){let t=Math.abs(b);if(o=r,b=0,_=0,h=!0,c="ground",s&&s.el){let y=s.el.getBoundingClientRect();l=u(l,y.left+18,y.right-18),g={el:s.el,x:l,y:r}}else g=J(l),o=i;s=null,pe=!1,oe=0,L+=u(t*.0016,.35,2.3)*(C.move==="heavy"?1.25:1),re=e+150,S(Math.min(14,(C.move==="heavy"?6:3)+Math.floor(t/200)),l,o,Math.min(150,t/8)),O=Number.MAX_SAFE_INTEGER}}c==="air"&&pe?oe=v*Math.PI*2*u((e-we)/Math.max(140,Pe),0,1):c!=="web"&&(oe=0),l=u(l,46,d-46)}L+=(1-q)*210*a,L*=Math.exp(-9.5*a),q=u(q+L*a,.6,1.34);let f="idle",N=e-U;if(T&&(V<2||de)?f=V<2?"jump":Math.floor(x/.085)%2===0?"runA":"runB":c==="web"||c==="blink"?f="jump":!h||c==="air"?f=b<0?"jump":"fall":e<Re?f="giveup":e<se?f="flee":e<re?f="land":c==="dash"?f=Math.floor(x/.085)%2===0?"runA":"runB":N>5e3?(f="sleep",e>Ze&&(Ze=e+1100,ie.push({x:l+30,y:o-66,vx:16,vy:-34,life:0,max:1.5,ch:"z"}))):e>Je?(Je=e+A(2600,5e3),Qe=e+140,f="idle"):e<Qe?f="blink":Y<l-34?f="lookL":Y>l+34?f="lookR":f=Math.floor((x+.4)/1.6)%2===0?"idle":"idle2",n.clearRect(0,0,d,E),T){n.globalAlpha=.5*m,n.fillStyle=We,n.fillRect(0,0,d,E),n.globalAlpha=1;let r=Math.floor(d*.52/le*w);if(r>0&&m>.01){n.fillStyle=K,n.textAlign="center",n.textBaseline="alphabetic",n.font=ae(600,D),n.globalAlpha=.55*m,n.fillText("-".repeat(r),d/2,i+2);let t=i-14-p*(d<640?64:96),y=n.createRadialGradient(d/2,t-z,0,d/2,t-z,92);y.addColorStop(0,Ee),y.addColorStop(1,"rgba(0,0,0,0)"),n.globalAlpha=.22*m*p,n.fillStyle=y,n.beginPath(),n.arc(d/2,t-z,92,0,6.2832),n.fill(),n.globalAlpha=.95*m*u(p*1.4,0,1),n.fillStyle=K,n.fillText(' .-""-. ',d/2,t-z*2.1),n.fillText("( (oo) )",d/2,t-z*1.1),n.fillText(" '-..-' ",d/2,t-z*.1),n.globalAlpha=1}}let G=i-o;T&&V<2||Xe(l,h?o:i,h?0:G,1);for(let r=ie.length-1;r>=0;r-=1){let t=ie[r];if(t.life+=a,t.life>=t.max){ie.splice(r,1);continue}t.vy+=(t.ch==="z"?-18:900)*a,t.x+=t.vx*a,t.y+=t.vy*a,n.globalAlpha=(1-t.life/t.max)*.6,n.fillStyle=Ee,n.font=ae(600,D),n.textAlign="center",n.fillText(t.ch,t.x,t.y)}n.globalAlpha=1;let P=1+(h?0:u(G/2400,0,.14)),ve=h?u(_/2600,-.12,.12):u(_/4200,-.08,.08),Z=h&&Math.abs(_)<40&&!T?u((Y-l)/d,-1,1)*.05*v:0;if(M&&c==="web"){let r=l,t=o-38,y=M.ax-r,k=M.ay-t,F=Math.abs(y)<Math.abs(k)*.6?"|":y*k>0?"\\":"/";n.save(),n.font=ae(700,D),n.textAlign="center",n.fillStyle=K,n.globalAlpha=.85;for(let W=1;W<13;W+=1)n.fillText(F,r+y*W/13,t+k*W/13);n.fillText("*",M.ax,M.ay),n.restore()}let je=c==="blink"?u((e-he)/260,0,1):0,ht=c==="blink"?je<.5?1-je*2:(je-.5)*2:1;(c==="dash"||c==="air"||c==="web")&&!(T&&V<2)&&Te(f,l-v*13,o-2,v,{sx:1/q,sy:q,scale:P,alpha:.15,angle:oe+(c==="web"?.45*v:0)});let gt=(f==="sleep"||f==="idle"||f==="idle2"||f==="giveup"||f==="lookL"||f==="lookR")&&!T?Math.sin(x*(1.6+j*.22)+j*1.7)*(f==="sleep"?1.6:2.2):0,De=o+gt;n.save(),n.translate(l,De),n.rotate(ve+Z+oe+(c==="web"?.45*v:0)),n.translate(-l,-De),Te(f,l,De,T&&V<2?1:v,{sx:1/q,sy:q,scale:P,alpha:(T&&o<-70?.75:1)*ht}),n.restore(),$("state",T?"intro":c),$("variant",String(j)),$("vname",C.rpg+" \xB7 "+C.name+" #"+j),$("pose",f),$("perch",g.el?"1":"0"),$("x",String(Math.round(l))),$("y",String(Math.round(o))),Q=requestAnimationFrame(_e)};B.classList.add("is-ready"),Q=requestAnimationFrame(_e);let lt=()=>{let e=Math.max(1,document.documentElement.scrollHeight-window.innerHeight),a=Math.max(0,Math.min(1,window.scrollY/e));if(dt){let i=Math.min(te.length-1,Math.floor(a*te.length+1e-4));i!==qe&&(qe=i,Ke(te[i]),S(6,l,o,75))}else!Be&&a>=Ie&&(Be=!0,S(7,l,o,80))};lt(),window.addEventListener("scroll",()=>{let e=window.scrollY;Ce+=Math.abs(e-ge),e!==ge&&(Le=e-ge),ge=e,U=performance.now(),lt()},{passive:!0}),window.addEventListener("pointermove",e=>{Y=e.clientX,ye=e.clientY,U=performance.now()},{passive:!0}),window.addEventListener("pointerdown",e=>{Y=e.clientX,ye=e.clientY,U=performance.now()},{passive:!0}),document.addEventListener("visibilitychange",()=>{document.hidden?(xe=!1,cancelAnimationFrame(Q)):xe||(xe=!0,He=performance.now(),Q=requestAnimationFrame(_e))})}var it=()=>yt();document.readyState==="loading"?document.addEventListener("DOMContentLoaded",it,{once:!0}):it();})();

// node build.js   puts everything into one file that works offline
const fs=require('fs'),p=require('path'),rd=f=>fs.readFileSync(p.join(__dirname,f),'utf8');
const code=['java.js','sim.js','sdk.js'].map(f=>rd('src/'+f).replace(/if \(typeof module[^\n]*\n?/g,'')).join('\n').replace(/<\/script/gi,'<\\/script');
const ex=['PedroShootPark','PinpointDrive','Pedro3Lap'].map(n=>({name:n+'.java',text:rd('examples/'+n+'.java').replace(/\r/g,'')}));
const pic='data:image/png;base64,'+fs.readFileSync(p.join(__dirname,'src/robot.png')).toString('base64');
const out=rd('src/page.html').replace('/*CODE*/',()=>code).replace('/*EX*/',()=>JSON.stringify(ex).replace(/</g,'\\u003c')).replace('/*PIC*/',()=>JSON.stringify(pic));
for(const n of ['BIOBUZZ Auto Simulator.html','index.html'])fs.writeFileSync(p.join(__dirname,n),out);console.log((out.length/1024).toFixed(0)+' KB');

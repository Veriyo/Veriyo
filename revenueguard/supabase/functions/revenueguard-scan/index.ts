import "jsr:@supabase/functions-js/edge-runtime.d.ts";
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const allow = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type":"application/json" };
const send = (status:number, value:unknown) => new Response(JSON.stringify(value),{status,headers:allow});
function validateTarget(raw:unknown):string {
  if (typeof raw !== "string" || raw.length > 300) throw new Error("Please supply a valid website URL.");
  let u:URL; try {u = new URL(raw);} catch {throw new Error("Enter a full URL beginning with https://.");}
  if (!["http:","https:"].includes(u.protocol) || u.username || u.password || u.port && !["80","443"].includes(u.port)) throw new Error("Only public HTTP/HTTPS websites are supported.");
  const host=u.hostname.toLowerCase();
  if (!host.includes(".") || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".test") || host.endsWith(".invalid") || host.endsWith(".example") || host.endsWith(".onion") || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith("[") || host.endsWith(".arpa")) throw new Error("Only publicly hosted domain names may be analysed.");
  u.hash="";return u.toString();
}
function authHeaders(jwt:string){return {"apikey": publicKey,"Authorization": "Bearer "+jwt,"Content-Type":"application/json"};}
function finding(id:string, priority:string, title:string, detail:string, evidence:string){return {id,priority,title,detail,evidence};}
Deno.serve(async (req:Request) => {
  if(req.method==="OPTIONS")return new Response(null,{headers:allow});
  if(req.method!=="POST")return send(405,{error:"Method not allowed"});
  try {
    const jwt=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
    if(!jwt || !projectUrl || !publicKey)return send(401,{error:"Authentication required."});
    const verified=await fetch(projectUrl+"/auth/v1/user",{headers:authHeaders(jwt)});
    if(!verified.ok)return send(401,{error:"Please sign in again."});
    const user=await verified.json(); if(!user?.id)return send(401,{error:"Invalid session."});
    const body=await req.json(); const siteId=body.site_id;
    if(typeof siteId!=="string" || !/^[0-9a-f-]{36}$/i.test(siteId))return send(400,{error:"Invalid site."});
    const query=await fetch(projectUrl+"/rest/v1/revenueguard_sites?id=eq."+encodeURIComponent(siteId)+"&select=id,url,name,owner_id",{headers:authHeaders(jwt)});
    if(!query.ok)return send(500,{error:"Could not load website."});
    const sites=await query.json();const site=sites[0];if(!site || site.owner_id!==user.id)return send(404,{error:"Site not found."});
    const url=validateTarget(site.url);
    // PageSpeed fetch is handled by Google's public diagnostics API. No direct target fetches or active checkout testing.
    const scanCount=await fetch(projectUrl+"/rest/v1/revenueguard_scans?site_id=eq."+encodeURIComponent(siteId)+"&select=created_at&order=created_at.desc&limit=1",{headers:authHeaders(jwt)});
    if(scanCount.ok){const rows=await scanCount.json(); if(rows[0] && Date.now()-new Date(rows[0].created_at).getTime()<10*60*1000)return send(429,{error:"One scan per website every 10 minutes. Please try later."});}
    const api="https://www.googleapis.com/pagespeedonline/v5/runPagespeed?strategy=mobile&category=performance&category=accessibility&url="+encodeURIComponent(url);
    const response=await fetch(api,{signal:AbortSignal.timeout(55000)});
    if(!response.ok){return send(502,{error: response.status===429?"PageSpeed has reached its request limit. Retry later.":"Google PageSpeed could not analyse this website (HTTP "+response.status+")."});}
    const data=await response.json();
    const lighthouse=data.lighthouseResult||{};const categories=lighthouse.categories||{};const audits=lighthouse.audits||{};
    const score=categories.performance?.score == null?null:Math.round(categories.performance.score*100);
    const accessibility=categories.accessibility?.score == null?null:Math.round(categories.accessibility.score*100);
    const metrics=[
      ["first-contentful-paint","First contentful paint"],["largest-contentful-paint","Largest contentful paint"],["total-blocking-time","Total blocking time"],["cumulative-layout-shift","Layout shift"],["speed-index","Speed index"]
    ].map(([k,label])=>({key:k,label,value:audits[k]?.displayValue||"Not available",score:audits[k]?.score??null}));
    const findings:any[]=[];
    const add=(k:string,priority:string,title:string,detail:string)=>{const a=audits[k];if(a && typeof a.score==="number" && a.score<0.9)findings.push(finding(k,priority,title,detail,a.displayValue||"Flagged by Lighthouse"));};
    add("largest-contentful-paint","high","Slow main content","Improve the loading of the largest visible element on mobile.");
    add("render-blocking-resources","medium","Render-blocking resources","Review resources delaying the initial page rendering.");
    add("unused-javascript","medium","Unused JavaScript","Reduce unnecessary JavaScript sent to mobile visitors.");
    add("modern-image-formats","medium","Image delivery","Use efficient image formats where appropriate.");
    add("uses-responsive-images","medium","Oversized images","Serve image sizes appropriate to mobile screens.");
    add("tap-targets","high","Small mobile tap targets","Increase spacing or size for important touch targets.");
    add("viewport","high","Mobile viewport issue","Ensure page supports mobile layouts correctly.");
    add("is-on-https","high","HTTPS issue","Review secure browsing for visitors.");
    if(score!==null && score<50)findings.unshift(finding("performance-score","high","Low mobile performance score","Investigate the main Lighthouse performance bottlenecks.",score+"/100"));
    const report={source:"Google PageSpeed Insights / Lighthouse",audited_url:data.id||url,fetch_time:lighthouse.fetchTime||new Date().toISOString(),score,accessibility,metrics,findings,disclaimer:"Public mobile performance diagnostics only. Not proof of broken checkout, revenue loss, or conversion rates."};
    const write=await fetch(projectUrl+"/rest/v1/revenueguard_scans",{method:"POST",headers:{...authHeaders(jwt),"Prefer":"return=representation"},body:JSON.stringify({site_id:siteId,owner_id:user.id,status:"complete",score,report})});
    if(!write.ok)return send(500,{error:"Scan completed but saving failed."});
    const saved=(await write.json())[0];
    return send(200,{scan:saved});
  } catch (e){return send(400,{error:String(e instanceof Error?e.message:e)});}
});

import "jsr:@supabase/functions-js/edge-runtime.d.ts";

// RevenueGuard v2: authenticated PageSpeed scan with a bounded public-HTML fallback.
// A fallback audit never presents a Lighthouse score or claims a broken checkout.
const projectUrl = Deno.env.get("SUPABASE_URL") || "";
const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const pageSpeedKey = Deno.env.get("PAGESPEED_API_KEY") || "";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json"
};
function json(status, payload) {
  return new Response(JSON.stringify(payload), {status, headers:cors});
}
function target(raw) {
  if (typeof raw !== "string" || raw.length < 8 || raw.length > 300) throw new Error("Please enter a valid public URL.");
  let url;
  try {url = new URL(raw);} catch {throw new Error("URL must begin with https:// or http://.");}
  if (!["http:","https:"].includes(url.protocol) || url.username || url.password || (url.port && !["80","443"].includes(url.port))) throw new Error("Only public HTTP(S) websites on standard ports are supported.");
  const host = url.hostname.toLowerCase();
  if (host.length > 253 || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host) ||
      host.split(".").some(x => !x || x.length > 63 || x.startsWith("-") || x.endsWith("-")) ||
      /\.(localhost|local|internal|lan|home|test|invalid|example|onion|arpa)$/i.test(host) ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    throw new Error("Only publicly hosted domain names are supported.");
  }
  url.hash = "";
  return url;
}
function globalIPv4(ip) {
  const a = ip.split(".").map(Number);
  if (a.length !== 4 || a.some(x => !Number.isInteger(x) || x < 0 || x > 255)) return false;
  const [x,y,z] = a;
  if (x === 0 || x === 10 || x === 127 || x >= 224 ||
    (x === 100 && y >= 64 && y <= 127) ||
    (x === 169 && y === 254) ||
    (x === 172 && y >= 16 && y <= 31) ||
    (x === 192 && (y === 0 || y === 168 || (y === 88 && z === 99))) ||
    (x === 198 && (y === 18 || y === 19 || (y === 51 && z === 100))) ||
    (x === 203 && y === 0 && z === 113)) return false;
  return true;
}
function globalIP(ip) {
  if (ip.includes(":")) {
    const value = ip.toLowerCase();
    return /^[23][0-9a-f]*:/.test(value) &&
      !/^2001:(0{0,3}:|db8:)/.test(value) &&
      !/^2002:/i.test(value);
  }
  return globalIPv4(ip);
}
// Reject internal-network DNS answers before any request. DNS rebinding is a
// residual risk: production-grade internet-wide scanning needs network egress
// enforcement, not only application-layer DNS validation.
async function publicDNS(host) {
  let addresses = [];
  for (const type of ["A","AAAA"]) {
    const dns = await fetch("https://dns.google/resolve?name="+encodeURIComponent(host)+"&type="+type, {
      signal:AbortSignal.timeout(4500),
      headers:{"Accept":"application/dns-json"}
    });
    if (!dns.ok) throw new Error("The DNS safety check is temporarily unavailable.");
    const data = await dns.json();
    if (data.Status !== 0 && data.Status !== 3) throw new Error("DNS lookup failed for this website.");
    addresses.push(...(data.Answer || []).filter(r => r.type === (type === "A" ? 1 : 28)).map(r=>r.data));
  }
  if (!addresses.length || addresses.some(ip => !globalIP(ip))) {
    throw new Error("Target DNS is unresolved or contains a non-public address. Scan blocked.");
  }
}
function evidence(id, priority, title, detail, value) {
  return {id,priority,title,detail,evidence:String(value)};
}
async function publicPage(urlString, unavailableReason) {
  let current=target(urlString), response=null, firstByteMs=0;
  const started=Date.now();
  // Inspect only the specified page. No crawling, scripts, form submissions or checkout actions.
  for (let i=0;i<3;i++) {
    await publicDNS(current.hostname);
    const begin=Date.now();
    response=await fetch(current.toString(), {
      method:"GET", redirect:"manual",
      headers:{"Accept":"text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
               "User-Agent":"RevenueGuard/1.1 (public website diagnostics)",
               "Cache-Control":"no-cache"},
      signal:AbortSignal.timeout(11000)
    });
    firstByteMs=Date.now()-begin;
    if (![301,302,303,307,308].includes(response.status)) break;
    const location=response.headers.get("location");
    if (!location || i===2) throw new Error("Website redirected too many times or without a destination.");
    current=target(new URL(location,current).toString());
    await response.body?.cancel();
  }
  const status=response.status;
  const contentType=response.headers.get("content-type") || "not provided";
  const isHTML=contentType.includes("text/html") || contentType.includes("application/xhtml+xml");
  const limit=650000;
  let parts=[],total=0,truncated=false;
  if (isHTML && response.body) {
    const reader=response.body.getReader();
    try {
      while (total<limit) {
        const next=await reader.read();
        if (next.done) break;
        const bytes=next.value;
        const remaining=limit-total;
        parts.push(bytes.subarray(0,remaining));
        total+=Math.min(bytes.length,remaining);
        if (bytes.length>remaining) {truncated=true;break;}
      }
      if (total>=limit) truncated=true;
    } finally {await reader.cancel().catch(()=>{});}
  } else {
    await response.body?.cancel().catch(()=>{});
  }
  const html=parts.map(x=>new TextDecoder().decode(x,{stream:false})).join("");
  const findings=[];
  const metrics=[
    {key:"http-response",label:"HTTP response",value:String(status),score:null},
    {key:"server-response",label:"Server response time",value:firstByteMs+" ms (server fetch)",score:null},
    {key:"content-type",label:"Content type",value:contentType.split(";")[0],score:null},
    {key:"https",label:"Final protocol",value:current.protocol.replace(":","").toUpperCase(),score:null}
  ];
  if (status>=500) {
    findings.push(evidence("http-5xx","high","Server returned an error","The public URL returned a server-error HTTP response to our request.",status));
  } else if (status===404 || status===410) {
    findings.push(evidence("http-not-found","high","Page not found","The URL returned HTTP "+status+" to our request; verify the page in a browser.",status));
  } else if (status===401 || status===403 || status===429) {
    findings.push(evidence("automated-access-restricted","low","Automated request restricted","The site may be blocking automated visitors. This alone is not a customer-facing problem.",status));
  }
  if (current.protocol!=="https:") {
    findings.push(evidence("no-https","high","Public URL is not HTTPS","The final address uses unencrypted HTTP. Check whether HTTPS is available and enforced.",current.toString()));
  }
  if (isHTML && status>=200 && status<300 && html.trim()) {
    const title=html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const hasViewport=/<meta\b[^>]*\bname\s*=\s*["']viewport["'][^>]*>/i.test(html);
    const hasDescription=/<meta\b[^>]*\bname\s*=\s*["']description["'][^>]*>/i.test(html);
    const imgs=[...html.matchAll(/<img\b[^>]*>/gi)].map(m=>m[0]);
    const noAlt=imgs.filter(i=>!/\balt\s*=/i.test(i)).length;
    metrics.push(
      {key:"initial-html",label:"HTML sampled",value:Math.round(total/1024)+" KiB"+(truncated?" (limited)":""),score:null},
      {key:"image-tags",label:"Image tags checked",value:String(imgs.length),score:null}
    );
    if (!truncated && !title) findings.push(evidence("no-title","medium","Missing page title","The initial HTML contained no page title, which can make search previews unclear.","No <title> tag found"));
    if (!truncated && !hasViewport) findings.push(evidence("no-viewport","medium","Missing viewport declaration","The initial HTML does not declare a mobile viewport; verify rendering on a phone.","No viewport meta tag found"));
    if (!truncated && !hasDescription) findings.push(evidence("no-meta-description","low","No meta description","Consider a description for search-result previews; this is not a checkout failure.","No meta description in initial HTML"));
    if (noAlt>0) findings.push(evidence("image-alt","low","Images without alt attributes","Review accessible text alternatives for image tags in the initial HTML.",noAlt+" image tag(s) missing alt attributes"));
  }
  return {
    source:"Public HTTP / initial HTML checks",
    mode:"basic",
    audited_url:current.toString(),
    fetch_time:new Date().toISOString(),
    score:null, accessibility:null,
    metrics, findings,
    note:"Google PageSpeed unavailable: "+unavailableReason+". This is a basic public-page inspection, not a mobile Lighthouse benchmark.",
    disclaimer:"No browser rendering, Core Web Vitals measurements, checkout testing or proof of lost sales. Automated requests can be blocked even when a site works normally.",
    duration_ms:Date.now()-started
  };
}
async function lighthousePage(urlString) {
  const api = new URL("https://www.googleapis.com/pagespeedonline/v5/runPagespeed");
  api.searchParams.set("strategy","mobile");
  api.searchParams.append("category","performance");
  api.searchParams.append("category","accessibility");
  api.searchParams.set("url",urlString);
  if (pageSpeedKey) api.searchParams.set("key",pageSpeedKey);
  const response=await fetch(api.toString(),{signal:AbortSignal.timeout(50000)});
  if (!response.ok) throw new Error(response.status===429?"Google quota exceeded":"Google returned HTTP "+response.status);
  const data=await response.json(), l=data.lighthouseResult;
  if(!l?.categories?.performance) throw new Error("Google did not return a Lighthouse report");
  const audits=l.audits||{}, score=Math.round(l.categories.performance.score*100);
  const accessibility=l.categories.accessibility?.score==null?null:Math.round(l.categories.accessibility.score*100);
  const metrics=[
    ["first-contentful-paint","First contentful paint"],
    ["largest-contentful-paint","Largest contentful paint"],
    ["total-blocking-time","Total blocking time"],
    ["cumulative-layout-shift","Layout shift"],
    ["speed-index","Speed index"]
  ].map(([k,label])=>({key:k,label,value:audits[k]?.displayValue||"Unavailable",score:audits[k]?.score??null}));
  const findings=[];
  const add=(k,priority,title,detail)=>{
    const a=audits[k];
    if(a && typeof a.score==="number" && a.score<0.9)
      findings.push(evidence(k,priority,title,detail,a.displayValue||"Flagged by Google Lighthouse"));
  };
  add("largest-contentful-paint","high","Slow main content","Improve the loading of the largest visible element on mobile.");
  add("render-blocking-resources","medium","Render-blocking resources","Review files delaying the first page render.");
  add("unused-javascript","medium","Unused JavaScript","Reduce unnecessary JavaScript downloaded by mobile visitors.");
  add("modern-image-formats","medium","Image delivery","Review image format opportunities.");
  add("uses-responsive-images","medium","Oversized images","Serve appropriately sized images on mobile screens.");
  add("tap-targets","high","Small mobile tap targets","Review spacing or size of touch targets.");
  add("viewport","high","Mobile viewport issue","Review viewport configuration.");
  add("is-on-https","high","HTTPS issue","Review secure browsing.");
  if(score<50) findings.unshift(evidence("performance-score","high","Low mobile performance score","Investigate the major Lighthouse performance bottlenecks.",score+"/100"));
  return {
    source:"Google PageSpeed Insights / Lighthouse",
    mode:"lighthouse",
    audited_url:data.id||urlString,
    fetch_time:l.fetchTime||new Date().toISOString(),
    score, accessibility, metrics, findings,
    disclaimer:"Lab performance diagnostics only. Not proof of broken checkout, lost revenue or real visitor conversion rates."
  };
}
function authHeaders(jwt) {
  return {"apikey":publicKey,"Authorization":"Bearer "+jwt,"Content-Type":"application/json"};
}
Deno.serve(async req=>{
  if(req.method==="OPTIONS")return new Response(null,{headers:cors});
  if(req.method!=="POST")return json(405,{error:"Method not allowed"});
  try {
    const jwt=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
    if(!jwt || !projectUrl || !publicKey)return json(401,{error:"Authentication required."});
    const verified=await fetch(projectUrl+"/auth/v1/user",{headers:authHeaders(jwt)});
    if(!verified.ok)return json(401,{error:"Sign in again."});
    const user=await verified.json();
    if(!user?.id)return json(401,{error:"Invalid session."});
    const body=await req.json(), id=body?.site_id;
    if(typeof id!=="string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
      return json(400,{error:"Invalid website ID."});
    const sitesRes=await fetch(projectUrl+"/rest/v1/revenueguard_sites?id=eq."+encodeURIComponent(id)+"&select=id,name,url,owner_id",{headers:authHeaders(jwt)});
    if(!sitesRes.ok)return json(502,{error:"Couldn't load the tracked website."});
    const sites=await sitesRes.json(), site=sites[0];
    if(!site || site.owner_id!==user.id)return json(404,{error:"Website not found."});
    const url=target(site.url).toString();
    const history=await fetch(projectUrl+"/rest/v1/revenueguard_scans?site_id=eq."+encodeURIComponent(id)+"&select=created_at&order=created_at.desc&limit=1",{headers:authHeaders(jwt)});
    if(!history.ok)return json(502,{error:"Couldn't verify scan limits."});
    const previous=(await history.json())[0];
    if(previous && Date.now()-new Date(previous.created_at).getTime()<10*60*1000)
      return json(429,{error:"Please allow 10 minutes between scans of the same website."});
    let report;
    try {
      report=await lighthousePage(url);
    } catch(err) {
      const cause=err instanceof Error?err.message:String(err);
      try {
        report=await publicPage(url,cause);
      } catch(fallbackErr) {
        return json(502,{error:"Google PageSpeed is unavailable, and basic page checks also failed: "+(fallbackErr instanceof Error?fallbackErr.message:String(fallbackErr))});
      }
    }
    const write=await fetch(projectUrl+"/rest/v1/revenueguard_scans",{
      method:"POST",
      headers:{...authHeaders(jwt),"Prefer":"return=representation"},
      body:JSON.stringify({site_id:id,owner_id:user.id,status:"complete",score:report.score,report})
    });
    if(!write.ok)return json(502,{error:"Diagnostics ran but couldn't be saved."});
    const records=await write.json();
    return json(200,{scan:records[0]});
  }catch(err) {
    const message=err instanceof Error?err.message:String(err);
    return json(400,{error:message});
  }
});

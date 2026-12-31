(() => {
"use strict";
const URL_BASE="https://xxigkehuqtwaihyxaahk.supabase.co";
const PUBLISHABLE_KEY="sb_publishable_eiHzLsBdrkhJxzFGsGKztQ_xHqvE9K8";
const $=id=>document.getElementById(id);
let client, user=null, sites=[], scans=[], tasks=[], prospects=[], selectedSite=null, working=false;
const clean=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const message=(s,error=false)=>{let el=$("toast");el.textContent=s;el.style.background=error?"#aa3737":"#14243b";el.hidden=false;setTimeout(()=>el.hidden=true,5500)};
const fail=e=>message(e?.message||String(e),true);
const short=s=>{try{return new URL(s).hostname}catch{return s}};
async function db(table,query){const r=await client.from(table).select(query||"*").order("created_at",{ascending:false}).limit(200);if(r.error)throw r.error;return r.data||[]}
async function refresh(){
 if(!user)return;
 try{
 const [ss,sc,tt,pp]=await Promise.all([db("revenueguard_sites"),db("revenueguard_scans"),db("revenueguard_tasks"),db("revenueguard_prospects")]);
 sites=ss;scans=sc;tasks=tt;prospects=pp;
 $("metric-sites").textContent=sites.length;$("metric-scans").textContent=scans.filter(x=>x.status==="complete").length;$("metric-tasks").textContent=tasks.filter(x=>x.status!=="resolved").length;$("metric-prospects").textContent=prospects.length;
 renderSites();renderProspects();renderTasks();renderReport();
 }catch(e){fail(e)}
}
function renderSites(){
 $("sites-list").innerHTML=sites.length?sites.map(s=>{
 const latest=scans.find(x=>x.site_id===s.id);
 return '<div class="item '+(selectedSite===s.id?"selected":"")+'"><div><strong>'+clean(s.name)+'</strong><small>'+clean(short(s.url))+'</small><small>'+clean(latest?("Last scan: "+new Date(latest.created_at).toLocaleString()):"Not scanned")+'</small></div><div class="actions"><button data-action="view" data-id="'+s.id+'">Report</button><button class="primary" data-action="scan" data-id="'+s.id+'">Scan mobile</button><button class="danger" data-action="remove-site" data-id="'+s.id+'">Remove</button></div></div>'
 }).join(""):'<p class="empty">No websites yet. Add a store to begin.</p>';
 $("task-site").innerHTML='<option value="">Select website</option>'+sites.map(s=>'<option value="'+s.id+'">'+clean(s.name)+'</option>').join("");
}
function renderReport(){
 const site=sites.find(s=>s.id===selectedSite);
 const latest=scans.find(s=>s.site_id===selectedSite);
 if(!site || !latest){$("scan-report").innerHTML='<p class="empty">Select a scanned website or run your first scan.</p>';return;}
 const r=latest.report||{},score=r.score, acc=r.accessibility, basic=r.mode==="basic";
 let out='<strong>'+clean(site.name)+'</strong><p class="muted">'+clean(r.audited_url||site.url)+'</p>';
 if(basic)out+='<div class="issue"><span class="tag">BASIC CHECK</span><strong>Public-page check completed</strong><p>'+clean(r.note||"Google PageSpeed was unavailable; limited HTTP and HTML checks were saved.")+'</p></div>';
 out+='<div class="summary"><span class="score '+(typeof score==="number"?(score<50?"bad":"ok"):"")+'">'+(score??"—")+'</span><div><strong>'+(basic?"HTTP / HTML inspection":"Mobile performance / 100")+'</strong><small class="muted">'+(basic?"No Lighthouse or Core Web Vitals score measured":"Accessibility: "+(acc??"—")+"/100 · Google Lighthouse")+'</small></div></div>';
 out+='<div class="report-grid">'+(r.metrics||[]).map(m=>'<div class="metric"><small>'+clean(m.label)+'</small><b>'+clean(m.value)+'</b></div>').join("")+'</div>';
 out+='<h3>Evidence-based findings ('+(r.findings||[]).length+')</h3>';
 out+=(r.findings||[]).map(f=>'<div class="issue"><span class="tag '+clean(f.priority)+'">'+clean(f.priority)+'</span><strong>'+clean(f.title)+'</strong><p>'+clean(f.detail)+'</p><small class="muted">'+clean(f.evidence)+'</small> <button class="small" data-action="task-from-finding" data-key="'+clean(f.id)+'">Create task</button></div>').join("")||'<p class="muted">No listed issues in this limited diagnostic.</p>';
 out+='<p class="report-footer">Source: '+clean(r.source||"Lighthouse")+' · '+clean(r.fetch_time||"")+'. Public checks do not establish broken checkout or lost revenue.</p>';
 $("scan-report").innerHTML=out;
}
function renderProspects(){
 $("prospects-list").innerHTML=prospects.length?prospects.map(p=>'<div class="item"><div><strong>'+clean(p.business_name)+'</strong><small>'+clean(p.website)+'</small><small>'+clean(p.contact)+'</small></div><div class="actions"><select aria-label="Prospect status" data-action="prospect-status" data-id="'+p.id+'">'+["new","contacted","interested","client","closed"].map(t=>'<option value="'+t+'" '+(p.status===t?"selected":"")+'>'+t+'</option>').join("")+'</select><button class="danger" data-action="remove-prospect" data-id="'+p.id+'">Remove</button></div></div>').join(""):'<p class="empty">No prospects added yet.</p>';
}
function renderTasks(){
 $("tasks-list").innerHTML=tasks.length?tasks.map(t=>'<div class="item"><div><strong>'+clean(t.title)+'</strong><small>'+clean(sites.find(s=>s.id===t.site_id)?.name||"Removed site")+' · '+clean(t.priority)+'</small></div><div class="actions"><select aria-label="Repair status" data-action="task-status" data-id="'+t.id+'">'+["open","in_progress","resolved"].map(x=>'<option value="'+x+'" '+(t.status===x?"selected":"")+'>'+x.replace("_"," ")+'</option>').join("")+'</select><button class="danger" data-action="remove-task" data-id="'+t.id+'">Remove</button></div></div>').join(""):'<p class="empty">No repair tasks yet.</p>';
}
async function insert(table,data){const {error}=await client.from(table).insert({...data,owner_id:user.id});if(error)throw error;await refresh()}
async function patch(table,id,data){const {error}=await client.from(table).update(data).eq("id",id);if(error)throw error;await refresh()}
async function remove(table,id){if(!confirm("Remove this record?"))return;const {error}=await client.from(table).delete().eq("id",id);if(error)throw error;await refresh()}
function signedIn(u){user=u; $("auth-view").hidden=!!u;$("dashboard").hidden=!u;$("signout").hidden=!u;$("user-email").textContent=u?.email||"";if(u)refresh()}
async function scan(id){
 if(working)return;working=true;const btn=document.querySelector('button[data-action="scan"][data-id="'+id+'"]');
 if(btn){btn.disabled=true;btn.textContent="Scanning…"}
 selectedSite=id;renderSites();renderReport();
 try{
 const {data,error}=await client.functions.invoke("revenueguard-scan",{body:{site_id:id}});
 if(error){let detail;try{detail=await error.context?.json()}catch{};throw new Error(detail?.error||error.message)}
 if(data?.error)throw new Error(data.error);
 message(data?.scan?.report?.mode==="basic"?"Basic checks saved. Google mobile scoring is temporarily unavailable.":"Mobile Lighthouse scan saved.");await refresh();
 }catch(e){fail(e)}finally{working=false;renderSites()}
}
document.addEventListener("DOMContentLoaded",async()=>{
 if(!window.supabase?.createClient){message("Supabase client could not load. Check internet access.",true);return}
 client=window.supabase.createClient(URL_BASE,PUBLISHABLE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
 const {data}=await client.auth.getSession();signedIn(data?.session?.user||null);
 client.auth.onAuthStateChange((_ev,session)=>{if(session?.user?.id!==user?.id)signedIn(session?.user||null)});
 $("auth-form").addEventListener("submit",async e=>{e.preventDefault();const email=$("auth-email").value.trim(),pw=$("auth-password").value;const target=$("auth-feedback");target.textContent="Checking account…";try{let r;if(pw){r=await client.auth.signInWithPassword({email,password:pw})}else{r=await client.auth.signInWithOtp({email,options:{emailRedirectTo:location.origin+location.pathname}})}if(r.error)throw r.error;target.textContent=pw?"Signed in successfully.":"Check your email for the secure sign-in link."}catch(err){target.textContent=err.message}});
 $("signout").addEventListener("click",()=>client.auth.signOut());
 document.querySelectorAll(".tab").forEach(tab=>tab.addEventListener("click",()=>{document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===tab));document.querySelectorAll(".tabpane").forEach(x=>x.hidden=x.id!=="pane-"+tab.dataset.tab)}));
 $("site-form").addEventListener("submit",async e=>{e.preventDefault();try{const url=new URL($("site-url").value.trim());if(!["http:","https:"].includes(url.protocol))throw new Error("Use a public HTTP/HTTPS website.");await insert("revenueguard_sites",{name:$("site-name").value.trim(),url:url.toString()});e.target.reset();message("Website added")}catch(err){fail(err)}});
 $("prospect-form").addEventListener("submit",async e=>{e.preventDefault();try{await insert("revenueguard_prospects",{business_name:$("p-name").value.trim(),website:$("p-url").value.trim(),contact:$("p-contact").value.trim()});e.target.reset();message("Prospect added")}catch(err){fail(err)}});
 $("task-form").addEventListener("submit",async e=>{e.preventDefault();try{await insert("revenueguard_tasks",{site_id:$("task-site").value,title:$("task-title").value.trim(),priority:$("task-priority").value});e.target.reset();message("Repair task added")}catch(err){fail(err)}});
 document.addEventListener("click",async e=>{const b=e.target.closest("[data-action]");if(!b)return;const id=b.dataset.id,act=b.dataset.action;try{
 if(act==="view"){selectedSite=id;renderSites();renderReport()}
 if(act==="scan")await scan(id);
 if(act==="remove-site"){await remove("revenueguard_sites",id);if(selectedSite===id)selectedSite=null;renderReport()}
 if(act==="remove-prospect")await remove("revenueguard_prospects",id);
 if(act==="remove-task")await remove("revenueguard_tasks",id);
 if(act==="task-from-finding"){const r=scans.find(x=>x.site_id===selectedSite)?.report;const f=r?.findings?.find(x=>x.id===b.dataset.key);if(f){await insert("revenueguard_tasks",{site_id:selectedSite,title:f.title,priority:f.priority,detail:f.detail,scan_id:scans.find(x=>x.site_id===selectedSite)?.id});message("Repair task created")}}
 }catch(err){fail(err)}});
 document.addEventListener("change",async e=>{const a=e.target.dataset.action;try{if(a==="prospect-status")await patch("revenueguard_prospects",e.target.dataset.id,{status:e.target.value});if(a==="task-status")await patch("revenueguard_tasks",e.target.dataset.id,{status:e.target.value})}catch(err){fail(err)}});
});
})();
/* Additive CRM workflows; existing keys, IDs, prices and attachment formats remain valid. */
const selectedAssetFiles=new WeakMap();
function assetList(value){return (Array.isArray(value)?value:value?[value]:[]).filter(Boolean);}
async function storedAssetsFromInput(input,existing){
  const assets=assetList(existing).slice();
  const files=selectedAssetFiles.get(input)||Array.from(input?.files||[]);
  for(const file of files){
    const asset=await storedAssetFromFile(file);
    if(asset && !assets.some(x=>x.data===asset.data)) assets.push(asset);
  }
  return assets;
}
function clearSelectedAssets(...ids){
  for(const id of ids){const el=document.getElementById(id);if(el){el.value='';selectedAssetFiles.delete(el);el.parentElement.querySelector('.attachment-count')?.remove();}}
}
const renderSingleStoredAsset=renderStoredAsset;
renderStoredAsset=function(asset,label){return assetList(asset).map((a,i)=>renderSingleStoredAsset(a,`${label} ${i+1}`)).join('');};
document.addEventListener('change',event=>{
  const input=event.target;
  if(input.type!=='file'||!input.multiple||!input.closest('#adminPanel')) return;
  const files=selectedAssetFiles.get(input)||[];
  for(const file of input.files) if(!files.some(x=>x.name===file.name && x.size===file.size && x.lastModified===file.lastModified)) files.push(file);
  selectedAssetFiles.set(input,files);
  let count=input.parentElement.querySelector('.attachment-count');
  if(!count){count=document.createElement('span');count.className='attachment-count';input.after(count);}
  count.textContent=` — ${files.length} ملف للإضافة (يمكن اختيار المزيد)`;
});
for(const name of ['Customer','Job']){
  const ids=name==='Customer'?['crmCustomerIdCard','crmCustomerTaxInvoice']:['crmJobBeforePhoto','crmJobAfterPhoto'];
  const reset=window[`reset${name}Form`],fill=window[`fill${name}Form`];
  window[`reset${name}Form`]=function(...args){clearSelectedAssets(...ids);return reset(...args);};
  window[`fill${name}Form`]=function(...args){clearSelectedAssets(...ids);return fill(...args);};
}
// Keep forms available on failures, and prevent double taps from making duplicate records.
for(const name of ['saveCustomer','saveJob','savePurchase','saveInventoryItem','saveExpense','deleteExpense','deleteInventoryItem','clearInventory','deleteStockMove','saveProject','deleteProject','saveTechnician','deleteCustomer','deleteTechnician','seedCrmDemo']){
  const original=window[name];let busy=false;
  window[name]=async function(...args){
    if(busy) return;
    busy=true;const before=cloneForCloud(crmData);
    const buttons=[...document.querySelectorAll(`[onclick="${name}()"]`)];buttons.forEach(b=>b.disabled=true);
    try{return await original(...args);}catch(error){
      crmData=before;
      toast(error?.message||'تعذر الحفظ؛ البيانات في النموذج، أعد المحاولة');
      showSyncState('لم يكتمل الحفظ — احتفظ بالنموذج وأعد المحاولة');
    }finally{busy=false;buttons.forEach(b=>b.disabled=false);}
  };
}
const previousCanAccessAdmin=canAccessAdmin;
canAccessAdmin=function(permission){return previousCanAccessAdmin(({completed:'jobs',receipts:'inventory'})[permission]||permission);};
function installCrmView(key,title,permission,content){
  const tab=document.querySelector(`[data-admin-view-tab="${permission}"]`);
  const button=document.createElement('button');button.className=tab.className;button.dataset.adminViewTab=key;button.textContent=title;button.onclick=()=>switchAdminView(key);tab.after(button);
  const view=document.createElement('section');view.className='admin-view hidden flex-1 overflow-y-auto admin-scroll p-5 fg-upgrade';view.dataset.adminView=key;view.innerHTML=content;
  document.querySelector('[data-admin-view="inventory"]').after(view);
}
const rangeFields=prefix=>`<div class="fg-filters"><label>من تاريخ <input type="date" id="${prefix}From" onchange="renderCrm()"></label><label>إلى تاريخ <input type="date" id="${prefix}To" onchange="renderCrm()"></label><label>بحث <input id="${prefix}Search" type="search" oninput="renderCrm()" placeholder="اسم العميل / الشغل / الفني"></label><button type="button" onclick="clearCrmRange('${prefix}')">كل التواريخ</button></div>`;
installCrmView('completed','الشغل المنفذ','jobs',`<h2>الشغل المنفذ</h2><p>سجل الشغل المكتمل حسب تاريخ التنفيذ، مع الاحتفاظ بملف العميل والفني.</p>${rangeFields('completed')}<div id="completedJobsList" class="fg-records"></div>`);
function clearCrmRange(prefix){['From','To','Search'].forEach(s=>document.getElementById(prefix+s).value='');renderCrm();}
function inCrmRange(date,prefix){
  const from=document.getElementById(prefix+'From')?.value,to=document.getElementById(prefix+'To')?.value;
  return (!from||date>=from)&&(!to||date<=to);
}
function jobCard(job,done){
  const customer=crmCustomerById(job.customerId);
  return `<article class="fg-record"><h3>${escapeHtml(job.title||'شغل')}</h3><p>${escapeHtml(customer?.name||'عميل غير محدد')} — ${escapeHtml(crmTeamNames(job).join('، ')||'الفني يُحدد لاحقًا')}</p><p>${escapeHtml(job.status)} · ${escapeHtml(done?actualVisitDate(job)||'تاريخ التنفيذ غير مسجل':(job.dueDate?(job.dueDate+(job.dueTime?' الساعة '+job.dueTime:'')):'بدون موعد'))}</p><p>${escapeHtml(job.report||job.description||'')}</p>${customerWorkHistory(job.customerId)}<div class="fg-actions"><button onclick="fillJobForm('${escapeJs(job.id)}')">فتح / تعديل الشغل</button>${done?`<button onclick="reopenJob('${escapeJs(job.id)}')">إرجاع للشغل المطلوب</button>`:`<button class="fg-primary" onclick="completeJob('${escapeJs(job.id)}')">✓ تم التنفيذ</button>`}</div></article>`;
}
function jobMatches(job,query){return [job.title,job.type,crmCustomerById(job.customerId)?.name,crmCustomerById(job.customerId)?.phone,...crmTeamNames(job)].join(' ').toLowerCase().includes(query);}
renderJobs=function(){
  const q=document.getElementById('crmJobSearch')?.value.trim().toLowerCase()||'';
  const filter=document.getElementById('crmJobFilter')?.value||'all';
  const list=crmData.jobs.filter(j=>j.status!=='تم التنفيذ'&&canAccessJobRecord(j)&&jobMatches(j,q)&&(filter==='all'||j.status===filter)&&(!todayFilterActive||j.dueDate===crmDate()||j.status==='جاري التنفيذ')&&inCrmRange(j.dueDate||'','required'));
  document.getElementById('crmJobsList').innerHTML=list.map(j=>jobCard(j,false)).join('')||'<p>لا يوجد شغل مطلوب مطابق.</p>';
};
function renderCompletedJobs(){
  if(!canAccessAdmin('jobs')) return;
  const q=document.getElementById('completedSearch').value.trim().toLowerCase();
  const list=crmData.jobs.filter(j=>j.status==='تم التنفيذ'&&canAccessJobRecord(j)&&jobMatches(j,q)&&inCrmRange(actualVisitDate(j),'completed')).sort((a,b)=>actualVisitDate(b).localeCompare(actualVisitDate(a)));
  document.getElementById('completedJobsList').innerHTML=`<p>${list.length} شغلانة منفذة</p>`+list.map(j=>jobCard(j,true)).join('');
}
async function completeJob(id){
  if(!requireAdminAccess('jobs')) return;
  const job=crmJobById(id);if(!job||!canAccessJobRecord(job)||job.status==='تم التنفيذ') return;
  if(!job.technicianId&&!job.technicianName){fillJobForm(id);toast('حدد الفني الذي نفذ الشغل ثم اختر حالة تم التنفيذ واحفظ');return;}
  const before={...job};job.status='تم التنفيذ';job.visitDate=crmDate();job.completedAt=new Date().toISOString();job.updatedAt=job.completedAt;
  try{await saveCrmData();renderCrm();toast('تم النقل إلى الشغل المنفذ');}catch{Object.assign(job,before);toast('تعذر حفظ التنفيذ؛ حاول مرة أخرى');}
}
async function reopenJob(id){
  if(!requireAdminAccess('jobs')) return;
  const job=crmJobById(id);if(!job||!canAccessJobRecord(job)) return;
  const before={...job};job.lastCompletedAt=job.completedAt;job.completedAt='';job.visitDate='';job.status='مطلوب';job.updatedAt=new Date().toISOString();
  try{await saveCrmData();renderCrm();toast('تم إرجاع الشغل للمطلوب');}catch{Object.assign(job,before);toast('تعذر الحفظ');}
}
const requiredRange=document.createElement('div');requiredRange.className='fg-upgrade';requiredRange.innerHTML='<div class="fg-filters"><label>موعد الشغل من <input id="requiredFrom" type="date" onchange="renderJobs()"></label><label>إلى <input id="requiredTo" type="date" onchange="renderJobs()"></label></div>';
document.getElementById('crmJobsList').before(requiredRange);
document.querySelector('#crmJobFilter option[value="تم التنفيذ"]')?.remove();

const priceOptions='<option value="0">السعر التجاري</option>'+[3,4,7,8].map(x=>`<option value="${x}">خصم ${x}% من التجاري</option>`).join('');
const priceField=document.getElementById('inventoryItemUnitPrice');
const priceMode=document.createElement('label');priceMode.className='fg-upgrade';priceMode.innerHTML=`طريقة حساب السعر<select id="inventoryPriceRate" onchange="updateInventoryLineTotalPreview()">${priceOptions}</select><small>السعر التجاري قبل الخصم، والنسبة تُحسب منه مرة واحدة. صافي السعر المسجل يظهر أسفل النموذج.</small>`;priceField.after(priceMode);
priceField.placeholder='السعر التجاري للوحدة';
function discountedInventoryPrice(base,rate){return Math.round(Number(base)*(1-Number(rate)/100)*100)/100;}
updateInventoryLineTotalPreview=function(){
  const qty=moneyValue(document.getElementById('inventoryItemQty')?.value),base=moneyValue(priceField.value),rate=Number(document.getElementById('inventoryPriceRate').value);
  const price=discountedInventoryPrice(base,rate);setText('inventoryLineTotalPreview',`السعر الصافي بعد الخصم: ${formatMoney(price)} | الإجمالي: ${formatMoney(qty*price)}`);
};
const beforeFillInventory=fillInventoryItemForm,beforeResetInventory=resetInventoryItemForm;
fillInventoryItemForm=function(id){beforeFillInventory(id);const item=inventoryItemById(id);if(!item||!canAccessAdmin('inventory'))return;const pricing=resolveInventoryPricing(item,DEALER_PRICE_MAP);priceField.value=pricing.dealerPrice;document.getElementById('inventoryPriceRate').value=String(pricing.priceRate);updateInventoryLineTotalPreview();};
resetInventoryItemForm=function(){document.getElementById('inventoryPriceRate').value='0';beforeResetInventory();};
// Calculate at the source form save, leaving all untouched stock prices intact.
const beforeInventoryPriceSave=saveInventoryItem;
saveInventoryItem=async function(){
  const base=Number(priceField.value),rate=Number(document.getElementById('inventoryPriceRate').value);
  if(!Number.isFinite(base)||base<0||![0,3,4,7,8].includes(rate)){toast('اكتب سعرًا صحيحًا');return;}
  inventoryPriceDraft={dealerPrice:base,priceRate:rate};
  try{return await beforeInventoryPriceSave();}finally{inventoryPriceDraft=null;}
};
let inventoryPriceDraft=null;
const beforeUpgradeCatalogChoice=applyCatalogChoice;
applyCatalogChoice=function(input,product){
  beforeUpgradeCatalogChoice(input,product);
  if(input.id==='inventoryItemName'){
    priceField.value=product?product.dealerPrice:'';
    updateInventoryLineTotalPreview();
  }
  if(input.id==='receiptModel'&&product){document.getElementById('receiptPrice').value=product.dealerPrice||0;}
};

installCrmView('receipts','وارد الأجهزة','inventory',`<h2>وارد الأجهزة</h2><p>اختار الموديل أو القدرة، حدد عدد الوحدات الواردة، والحفظ بيضيفها للمخزن على طول من غير خطوة تانية. السيريال اختياري — ولو كتبته بيخص وحدة واحدة من العدد.</p><form id="receiptForm" class="fg-receipt-form"><input type="hidden" id="receiptId"><label>تاريخ الاستلام<input id="receiptDate" type="date" required></label><label>الصنف في المخزن<select id="receiptItem"><option value="">صنف جديد</option></select></label><label>اسم الجهاز / الموديل<input id="receiptModel" required></label><label>عدد الوحدات الواردة<input id="receiptQuantity" type="number" min="1" step="1" value="1" required></label><label>السيريال (اختياري — لوحدة واحدة)<input id="receiptSerial" dir="ltr" autocomplete="off" placeholder="اتركه فاضي لو مش متاح"></label><label>المالك<select id="receiptOwner"></select></label><label>السعر التجاري للوحدة<input id="receiptPrice" type="number" min="0" step=".01" value="0" required></label><label>طريقة التسعير<select id="receiptRate">${priceOptions}</select></label><label>صور الجهاز / السيريال<input id="receiptPhotos" type="file" accept="image/*" multiple></label><p id="receiptOcrStatus" role="status">الصور بتتحفظ مع سجل الجهاز. راجع الموديل والعدد قبل الحفظ.</p><label>ملاحظات<textarea id="receiptNotes"></textarea></label><button id="receiptSave" type="submit" class="fg-primary">حفظ الوارد وإضافته للمخزن</button><button id="receiptCancel" type="button" onclick="resetReceiptForm()" hidden>إلغاء التعديل</button></form>${rangeFields('receipts')}<div id="receiptList" class="fg-records"></div>`);
document.getElementById('receiptDate').value=crmDate();
enhanceModelInput(document.getElementById('receiptModel'));
document.getElementById('receiptForm').addEventListener('submit',e=>{e.preventDefault();saveReceipt();});
document.getElementById('receiptItem').addEventListener('change',e=>{
  const item=inventoryItemById(e.target.value);if(!item)return;
  const pricing=resolveInventoryPricing(item,DEALER_PRICE_MAP);document.getElementById('receiptModel').value=item.name;document.getElementById('receiptPrice').value=pricing.dealerPrice;document.getElementById('receiptRate').value=String(pricing.priceRate);
});
function renderReceipts(){
  if(!canAccessAdmin('inventory'))return;
  const select=document.getElementById('receiptItem'),selected=select.value;
  select.innerHTML='<option value="">صنف جديد</option>'+(crmData.inventory||[]).map(i=>`<option value="${escapeHtml(i.id)}">${escapeHtml(i.name)}</option>`).join('');
  if([...select.options].some(o=>o.value===selected))select.value=selected;
  syncInventoryOwnerControls();
  const ownerEl=document.getElementById('receiptOwner');
  if(ownerEl&&!ownerEl.value)ownerEl.value='FG';
  const q=document.getElementById('receiptsSearch').value.trim().toLowerCase();
  const list=(crmData.receipts||[]).filter(r=>inCrmRange(r.date,'receipts')&&[r.model,r.serial,r.notes].join(' ').toLowerCase().includes(q)).sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const units=list.reduce((sum,r)=>sum+moneyValue(r.quantity||1),0);
  document.getElementById('receiptList').innerHTML=`<p>${list.length} سجل وارد — ${formatPrice(units)} وحدة</p>`+list.map(r=>`<article class="fg-record"><h3>${escapeHtml(r.model)} — ${formatPrice(moneyValue(r.quantity||1))} وحدة</h3><p>${escapeHtml(r.date||'')} · ${escapeHtml(inventoryOwnerLabel(inventoryOwner({owner:r.owner||inventoryItemById(r.itemId)?.owner})))}</p><p dir="ltr">${r.serial?escapeHtml(r.serial):'بدون سيريال'}</p><p>${escapeHtml(r.notes||'')}</p><div class="fg-photos">${renderStoredAsset(r.photos,'الجهاز / السيريال')}</div><div class="fg-actions"><button type="button" onclick="fillReceiptForm('${escapeJs(r.id)}')">تعديل الوارد</button></div></article>`).join('');
}
let receiptBusy=false;
function resetReceiptForm(){
  const form=document.getElementById('receiptForm');
  if(form)form.reset();
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=value;};
  set('receiptId','');
  set('receiptDate',crmDate());
  set('receiptQuantity','1');
  set('receiptSerial','');
  set('receiptOwner','FG');
  set('receiptNotes','');
  set('receiptPrice','0');
  clearSelectedAssets('receiptPhotos');
  const save=document.getElementById('receiptSave');if(save)save.textContent='حفظ الوارد وإضافته للمخزن';
  const cancel=document.getElementById('receiptCancel');if(cancel)cancel.hidden=true;
  const status=document.getElementById('receiptOcrStatus');if(status)status.textContent='الصور بتتحفظ مع سجل الجهاز. راجع الموديل والعدد قبل الحفظ.';
}
function fillReceiptForm(id){
  if(!requireAdminAccess('inventory'))return;
  const receipt=(crmData.receipts||[]).find(r=>r.id===id);
  if(!receipt)return;
  const set=(fieldId,value)=>{const el=document.getElementById(fieldId);if(el)el.value=value;};
  set('receiptId',receipt.id);
  set('receiptDate',receipt.date||crmDate());
  set('receiptItem',receipt.itemId||'');
  set('receiptModel',receipt.model||'');
  set('receiptQuantity',String(moneyValue(receipt.quantity||1)||1));
  set('receiptSerial',receipt.serial||'');
  set('receiptOwner',inventoryOwner({owner:receipt.owner||inventoryItemById(receipt.itemId)?.owner}));
  set('receiptPrice',String(receipt.dealerPrice??''));
  set('receiptRate',String(receipt.priceRate??''));
  set('receiptNotes',receipt.notes||'');
  const save=document.getElementById('receiptSave');if(save)save.textContent='حفظ تعديل الوارد';
  const cancel=document.getElementById('receiptCancel');if(cancel)cancel.hidden=false;
  const status=document.getElementById('receiptOcrStatus');if(status)status.textContent='تعديل سجل وارد موجود — الحفظ بيحدّث نفس السجل ونفس حركة المخزن.';
  document.getElementById('receiptForm').scrollIntoView({behavior:'smooth',block:'center'});
}
async function saveReceipt(){
  if(receiptBusy||!requireAdminAccess('inventory'))return;
  const get=id=>document.getElementById(id).value.trim();
  const id=get('receiptId')||crmId('receipt');
  const existing=(crmData.receipts||[]).find(r=>r.id===id)||null;
  const serial=get('receiptSerial').toUpperCase(),model=get('receiptModel'),date=get('receiptDate'),base=Number(get('receiptPrice')),rate=Number(get('receiptRate'));
  const quantity=Math.max(1,Math.floor(moneyValue(get('receiptQuantity')||'1'))||1);
  if(!model||!date||!Number.isFinite(base)||base<0){toast('أكمل التاريخ والموديل والسعر الصحيح');return;}
  if(serial&&(crmData.receipts||[]).some(r=>r.id!==id&&String(r.serial||'').toUpperCase()===serial)){toast('السيريال مسجل بالفعل على جهاز تاني؛ غيّره أو امسحه');return;}
  receiptBusy=true;document.getElementById('receiptSave').disabled=true;const before=cloneForCloud(crmData);
  try{
    const photos=await storedAssetsFromInput(document.getElementById('receiptPhotos'),existing?.photos||[]);
    const now=new Date().toISOString();
    const owner=normalizeInventoryOwner(get('receiptOwner'))||inventoryOwner(existing?{owner:existing.owner}:null);
    let item=inventoryItemById(existing?.itemId||get('receiptItem'));
    if(!item){
      const price=discountedInventoryPrice(base,rate);
      item={id:crmId('item'),name:model,qty:'0',quantity:'0',unit:'قطعة',unitPrice:String(price),unitCost:String(price),cost:String(price),dealerPrice:base,priceRate:rate,owner,createdAt:now,updatedAt:now};
      crmData.inventory.push(item);
    }
    // سجل وارد واحد = حركة مخزن واحدة بعدد الوحدات. التعديل بيحدّث نفس السجل بدل ما يضيف واحد جديد.
    const receipt={...(existing||{}),id,itemId:item.id,serial,quantity,model,date,owner,photos,notes:get('receiptNotes'),dealerPrice:base,priceRate:rate,unitPrice:discountedInventoryPrice(base,rate),createdAt:existing?.createdAt||now,updatedAt:now};
    crmData.receipts=crmData.receipts||[];
    if(existing)crmData.receipts=crmData.receipts.map(r=>r.id===id?receipt:r);
    else crmData.receipts.push(receipt);
    await saveCrmData();
    resetReceiptForm();renderCrm();
    toast(existing?'تم تعديل الوارد وتحديث المخزن':'تم حفظ الوارد وإضافته للمخزن');
  }catch(error){crmData=before;toast(error.message||'تعذر حفظ الوارد؛ أعد المحاولة');}
  finally{receiptBusy=false;document.getElementById('receiptSave').disabled=false;}
}
// الرصيد = رصيد الصنف + وحدات سجلات الوارد. السجلات القديمة اللي ملهاش عدد بتتحسب وحدة واحدة.
const beforeReceiptBalance=inventoryBalance;
inventoryBalance=function(id){
  const units=(crmData.receipts||[]).filter(r=>r.itemId===id).reduce((sum,r)=>sum+moneyValue(r.quantity||1),0);
  return beforeReceiptBalance(id)+units;
};

const beforeUpgradeRenderCrm=renderCrm;
renderCrm=function(){beforeUpgradeRenderCrm();renderCompletedJobs();renderReceipts();};
const backup=document.createElement('div');backup.className='fg-upgrade fg-backup';backup.innerHTML='<p>الصور والمستندات محفوظة على هذا الجهاز. احتفظ بنسخة احتياطية قبل تغيير الجهاز أو مسح بيانات المتصفح. لا يوجد حد لعدد الصور؛ المساحة المتاحة وحجم الملف هما الحد.</p><button type="button" onclick="exportFullCrmBackup()">تنزيل نسخة احتياطية بالصور</button>';
document.getElementById('crmCustomerNotes').after(backup);

function inventoryPricingDetails(item){
  const pricing=resolveInventoryPricing(item,DEALER_PRICE_MAP);
  if(pricing.basis==='unverified') return '<p class="text-xs text-slate-500 mt-2">سعر مسجل يدويًا — راجع السعر التجاري قبل تغيير نسبة الخصم.</p>';
  return `<p class="text-sm mt-2">السعر التجاري: <strong>${formatMoney(pricing.dealerPrice)}</strong> | ${pricing.priceRate ? `خصم ${pricing.priceRate}%` : 'بدون خصم'}</p>`;
}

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
canAccessAdmin=function(permission){return previousCanAccessAdmin(({completed:'jobs',receipts:'inventory',sales:'inventory'})[permission]||permission);};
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

/* صادرات الأجهزة: بيع من المخزن بمالك محدد، بأساس حساب يختاره المستخدم (السعر التجاري أو نسبة مكسب). */
const saleBuyerState={mode:'customer',customerId:''};
const saleCustomerFormFields={
  id:'', name:'saleNewCustomerName', phone:'saleNewCustomerPhone', altPhone:'saleNewCustomerAltPhone',
  area:'saleNewCustomerArea', address:'saleNewCustomerAddress', status:'saleNewCustomerStatus',
  parentCustomerId:'saleNewCustomerParent', engineer:'saleNewCustomerEngineer', idCard:'saleNewCustomerIdCard', taxInvoice:'saleNewCustomerTaxInvoice',
  notes:'saleNewCustomerNotes'
};
const SALE_BASIS_LABELS={commercial:'السعر التجاري','3':'نسبة مكسب 3%','4':'نسبة مكسب 4%','7':'نسبة مكسب 7%','8':'نسبة مكسب 8%',custom:'نسبة أكتبها بنفسي'};
installCrmView('sales','صادرات الأجهزة','inventory',`<h2>صادرات الأجهزة</h2><p>بيع جهاز من المخزن: اختار الجهاز والملاك، حدد العدد وأساس الحساب، واختار عميل مسجل أو سجّل عميل جديد أو اكتب مشتري بسيط. الخصم بيتحسب من مخزن المالك اللي هتختاره بس.</p><form id="saleForm" class="fg-receipt-form"><input type="hidden" id="saleId"><label>الجهاز من المخزن<select id="saleItem" onchange="saleItemChanged()"></select></label><label>الملاك (المخزن اللي هيخرج منه)<select id="saleOwner" onchange="updateSalePreview()"></select></label><label>العدد<input id="saleQty" type="number" min="1" step="1" value="1" oninput="updateSalePreview()"></label><p id="saleAvailable" role="status">المتاح: —</p><label>أساس الحساب<select id="saleBasis" onchange="saleBasisChanged()"><option value="commercial">السعر التجاري</option><option value="3">نسبة مكسب 3%</option><option value="4">نسبة مكسب 4%</option><option value="7">نسبة مكسب 7%</option><option value="8">نسبة مكسب 8%</option><option value="custom">نسبة أكتبها بنفسي</option></select></label><label id="saleCustomPctWrap" class="fg-sale-custompct" hidden>اكتب النسبة هنا<span class="fg-pct-suffix"><input id="saleCustomPct" type="number" inputmode="decimal" step=".01" placeholder="مثال: 12.5" oninput="saleCustomPctTyped()"><b>%</b></span></label><label id="saleUnitPriceLabel">سعر الوحدة<input id="saleUnitPrice" type="number" min="0" step=".01" value="0" oninput="salePriceTyped()"></label><label id="saleMarginLabel">نسبة المكسب %<span class="fg-pct"><input id="saleMargin" type="number" step=".01" value="0" oninput="saleMarginTyped()"></span></label><p id="saleBasisHint" class="fg-sale-hint" role="status"></p><p id="salePreview" role="status">الإجمالي: 0</p><p id="saleResult" class="fg-sale-result fg-even" role="status">اختار جهاز عشان يظهر المكسب أو الخسارة</p><label>تاريخ البيع<input id="saleDate" type="date" required></label><div class="fg-sale-buyer" role="group" aria-label="نوع المشتري"><button type="button" id="saleBuyerRegistered" onclick="setSaleBuyerMode('customer')">عميل مسجل</button><button type="button" id="saleBuyerNew" onclick="setSaleBuyerMode('new')">عميل جديد</button><button type="button" id="saleBuyerLight" onclick="setSaleBuyerMode('light')">مشتري بسيط</button></div><p id="saleBuyerModeLabel" role="status">البيع لعميل مسجل — يظهر في سجله وفواتيره</p><div id="saleCustomerBox"><input id="saleCustomerSearch" type="search" autocomplete="off" placeholder="ابحث عن العميل بالاسم أو الرقم..." oninput="renderSaleCustomerResults()"><p id="saleCustomerSelected" role="status">اختار العميل من القائمة</p><div id="saleCustomerResults"></div></div><div id="saleNewCustomerBox" class="fg-sale-newcustomer" hidden><p class="fg-sale-note">تسجيل عميل جديد بنفس بيانات شاشة العملاء — يتسجل في سجل العملاء وقت حفظ البيع.</p><label>اسم العميل<input id="saleNewCustomerName" type="text" autocomplete="off" placeholder="اسم العميل"></label><label>رقم الهاتف الأساسي<input id="saleNewCustomerPhone" type="tel" placeholder="رقم الهاتف الأساسي"></label><label>رقم بديل<input id="saleNewCustomerAltPhone" type="tel" placeholder="رقم بديل (اختياري)"></label><label>المنطقة / المدينة<input id="saleNewCustomerArea" type="text" placeholder="المنطقة / المدينة"></label><label>العنوان التفصيلي<input id="saleNewCustomerAddress" type="text" placeholder="العنوان التفصيلي"></label><label>حالة العميل<select id="saleNewCustomerStatus"><option value="جديد">جديد</option><option value="نشط">نشط</option><option value="متابعة">متابعة</option><option value="عميل مهم">عميل مهم</option><option value="مديونية">مديونية</option></select></label><label>تابع لعميل آخر<select id="saleNewCustomerParent"><option value="">عميل مستقل (غير تابع لعميل آخر)</option></select></label><label>تابع لمين<select id="saleNewCustomerEngineer" onchange="customerEngineerChanged('saleNewCustomerEngineer','saleNewCustomerEngineerNew')"></select><input id="saleNewCustomerEngineerNew" type="text" placeholder="اكتب اسم المهندس الجديد" class="hidden"></label><label class="fg-sale-file">بطاقة العميل<input id="saleNewCustomerIdCard" type="file" accept="image/*,.pdf,application/pdf" multiple></label><label class="fg-sale-file">فاتورة ضريبية<input id="saleNewCustomerTaxInvoice" type="file" accept="image/*,.pdf,application/pdf" multiple></label><label>ملاحظات داخلية<textarea id="saleNewCustomerNotes" rows="2" placeholder="ملاحظات داخلية"></textarea></label></div><div id="saleLightBox" class="fg-sale-light" hidden><label>اسم المشتري<input id="saleBuyerName" placeholder="مثال: شركة النور"></label><label>رقم المشتري<input id="saleBuyerPhone" type="tel" placeholder="مثال: 01001234567"></label></div><label>ملاحظات<textarea id="saleNotes"></textarea></label><button id="saleSave" type="submit" class="fg-primary">تسجيل البيع وخصم المخزن</button><button id="saleCancelEdit" type="button" onclick="resetSaleForm()" hidden>إلغاء التعديل</button></form><div id="saleList" class="fg-records"></div>`);
document.getElementById('saleDate').value=crmDate();
document.getElementById('saleForm').addEventListener('submit',e=>{e.preventDefault();saveSale();});
function saleById(id){return (crmData.sales||[]).find(sale=>sale.id===id)||null;}
function saleAvailable(itemId,owner){
  if(!itemId)return 0;
  const editing=saleById(document.getElementById('saleId')?.value||'');
  const back=editing&&editing.status!=='cancelled'&&editing.itemId===itemId&&editing.owner===owner?moneyValue(editing.qty):0;
  return inventoryOwnerUnits(itemId,owner)+back;
}
function saleItemCost(itemId){return moneyValue(inventoryUnitPrice(inventoryItemById(itemId)));}
function saleCommercialPrice(itemId){
  const item=inventoryItemById(itemId);
  if(!item)return 0;
  const pricing=resolveInventoryPricing(item,DEALER_PRICE_MAP);
  return moneyValue(pricing.dealerPrice);
}
function saleBasisValue(){return document.getElementById('saleBasis')?.value||'commercial';}
function setSaleUnitPriceValue(value){const el=document.getElementById('saleUnitPrice');if(el)el.value=String(value);}
function renderSaleItemOptions(){
  const select=document.getElementById('saleItem');if(!select)return;
  const current=select.value;
  select.innerHTML=(crmData.inventory||[]).length
    ? (crmData.inventory||[]).map(item=>`<option value="${escapeHtml(item.id)}">${escapeHtml(item.name)} — إجمالي ${formatPrice(inventoryBalance(item.id))}</option>`).join('')
    : '<option value="">أضف صنف للمخزن أولًا</option>';
  if([...select.options].some(option=>option.value===current))select.value=current;
  renderSaleOwnerOptions();
  const priceEl=document.getElementById('saleUnitPrice');
  const fresh=!(document.getElementById('saleId')?.value||'');
  if(fresh&&priceEl&&(priceEl.value===''||moneyValue(priceEl.value)===0))applySaleBasis();
}
function renderSaleOwnerOptions(){
  const select=document.getElementById('saleOwner');if(!select)return;
  const itemId=document.getElementById('saleItem').value;
  const allOwners=inventoryOwnerOptions();
  const itemOwners=itemId?inventoryItemOwners(itemId):[];
  const owners=itemId?[...itemOwners,...allOwners.filter(o=>!itemOwners.includes(o))]:allOwners;
  const current=select.value;
  select.innerHTML=owners.map(owner=>`<option value="${escapeHtml(owner)}">${escapeHtml(inventoryOwnerLabel(owner))} — متاح ${formatPrice(saleAvailable(itemId,owner))}</option>`).join('');
  select.value=owners.includes(current)?current:(owners[0]||'FG');
  updateSalePreview();
}
function applySaleBasis(){
  const basis=saleBasisValue();
  const pctWrap=document.getElementById('saleCustomPctWrap');
  if(pctWrap)pctWrap.hidden = basis!=='custom';
  const itemId=document.getElementById('saleItem')?.value||'';
  const cost=saleItemCost(itemId);
  const margin=document.getElementById('saleMargin');
  if(basis==='commercial'){
    setSaleUnitPriceValue(saleCommercialPrice(itemId)||cost);
    if(margin)margin.readOnly=true;
    markSaleField('');
  }else if(basis==='custom'){
    if(margin){margin.readOnly=false;markSaleField('margin');}
    const percent=moneyValue(margin?.value||0);
    setSaleUnitPriceValue(Math.round(cost*(1+percent/100)*100)/100);
    if(margin&&document.activeElement!==margin){margin.focus();try{margin.select();}catch{}}
  }else{
    const percent=Number(basis);
    if(margin)margin.value=String(percent);
    if(margin)margin.readOnly=true;
    setSaleUnitPriceValue(Math.round(cost*(1+percent/100)*100)/100);
  }
  updateSalePreview();
}
function saleBasisChanged(){
  const basis=saleBasisValue();
  const wrap=document.getElementById('saleCustomPctWrap');
  if(wrap)wrap.hidden = basis!=='custom';
  const input=document.getElementById('saleCustomPct');
  if(basis==='custom'&&input){input.value='';}
  applySaleBasis();
  if(basis==='custom'&&input){
    try{input.focus({preventScroll:false});}catch{input.focus();}
    try{input.scrollIntoView({block:'center',behavior:'smooth'});}catch{}
    let sc=input.parentElement;
    while(sc&&sc!==document.body){ if(sc.scrollHeight>sc.clientHeight+20){ sc.scrollTop += input.getBoundingClientRect().top - sc.getBoundingClientRect().top - (sc.clientHeight/2) + 40; break; } sc=sc.parentElement; }
  }
}
function saleCustomPctTyped(){
  const input=document.getElementById('saleCustomPct');
  const basis=document.getElementById('saleBasis');
  if(basis)basis.value='custom';
  const margin=document.getElementById('saleMargin');
  if(margin){margin.readOnly=false;margin.value=input?input.value:'0';}
  const cost=saleItemCost(document.getElementById('saleItem')?.value||'');
  const percent=moneyValue(input?.value||0);
  setSaleUnitPriceValue(Math.round(cost*(1+percent/100)*100)/100);
  markSaleField('margin');
  updateSalePreview();
}
function markSaleField(which){
  const priceLabel=document.getElementById('saleUnitPriceLabel');
  const marginLabel=document.getElementById('saleMarginLabel');
  if(priceLabel)priceLabel.classList.toggle('fg-sale-active',which==='price');
  if(marginLabel)marginLabel.classList.toggle('fg-sale-active',which==='margin');
  const hint=document.getElementById('saleBasisHint');
  if(hint)hint.textContent=which==='margin'?'اكتب النسبة هنا — السعر والمكسب يتحدثوا فورًا':'عدّلت السعر بنفسك — النسبة والمكسب بيتحسبوا من السعر';
}
function saleItemChanged(){
  renderSaleOwnerOptions();
  applySaleBasis();
}
function updateSalePreview(){
  const itemId=document.getElementById('saleItem')?.value||'';
  const owner=document.getElementById('saleOwner')?.value||'FG';
  const qty=Math.max(1,Math.floor(moneyValue(document.getElementById('saleQty')?.value||1))||1);
  const available=saleAvailable(itemId,owner);
  const unit=moneyValue(document.getElementById('saleUnitPrice')?.value);
  const cost=saleItemCost(itemId);
  const percent=cost>0?((unit-cost)/cost)*100:0;
  const availEl=document.getElementById('saleAvailable');
  if(availEl)availEl.textContent=itemId?`المتاح من ${inventoryOwnerLabel(owner)}: ${formatPrice(available)} وحدة`:'اختار جهاز من المخزن';
  const preview=document.getElementById('salePreview');
  if(preview)preview.innerHTML=itemId?`الإجمالي: <b>${formatMoney(unit*qty)}</b> | تكلفة الوحدة ${formatMoney(cost)} | فرق الوحدة ${formatMoney(unit-cost)}`:'الإجمالي: 0';
  const resultEl=document.getElementById('saleResult');
  if(resultEl){
    const diff=unit-cost;
    const totalDiff=diff*qty;
    if(!itemId){
      resultEl.className='fg-sale-result fg-even';
      resultEl.textContent='اختار جهاز عشان يظهر المكسب أو الخسارة';
    }else if(diff>0.004){
      resultEl.className='fg-sale-result fg-profit';
      resultEl.textContent=`مكسب ${formatMoney(totalDiff)} (${formatPrice(Math.round(percent*100)/100)}% فوق التكلفة)`;
    }else if(diff<-0.004){
      resultEl.className='fg-sale-result fg-loss';
      resultEl.textContent=`خسارة ${formatMoney(Math.abs(totalDiff))} (${formatPrice(Math.round(percent*100)/100)}% تحت التكلفة)`;
    }else{
      resultEl.className='fg-sale-result fg-even';
      resultEl.textContent='لا مكسب ولا خسارة — البيع بسعر التكلفة';
    }
  }
  const margin=document.getElementById('saleMargin');
  const basis=saleBasisValue();
  if(margin&&document.activeElement!==margin&&basis!=='custom'){
    margin.value=basis==='commercial'?String(Math.round(percent*100)/100):basis;
  }
}
function salePriceTyped(){
  // سعر مكتوب بالإيد = أساس حر بالنسبة اللي بتطلع منه
  const basis=document.getElementById('saleBasis');
  if(basis&&basis.value!=='custom')basis.value='custom';
  const margin=document.getElementById('saleMargin');
  if(margin)margin.readOnly=false;
  const cost=saleItemCost(document.getElementById('saleItem')?.value||'');
  const unit=moneyValue(document.getElementById('saleUnitPrice')?.value);
  const derivedPercent=cost>0?Math.round(((unit-cost)/cost)*10000)/100:0;
  if(margin)margin.value=String(derivedPercent);
  syncSaleCustomPct(derivedPercent);
  markSaleField('price');
  updateSalePreview();
}
function syncSaleCustomPct(value){
  const custom=document.getElementById('saleCustomPct');
  if(custom)custom.value=String(value);
}
function saleMarginTyped(){
  const basis=document.getElementById('saleBasis');
  if(basis&&basis.value!=='custom')basis.value='custom';
  const cost=saleItemCost(document.getElementById('saleItem').value);
  const percent=moneyValue(document.getElementById('saleMargin').value);
  syncSaleCustomPct(percent);
  setSaleUnitPriceValue(Math.round(cost*(1+percent/100)*100)/100);
  markSaleField('margin');
  updateSalePreview();
}
function renderSaleNewCustomerParents(){
  const select=document.getElementById('saleNewCustomerParent');
  if(!select)return;
  const current=select.value;
  select.innerHTML='<option value="">عميل مستقل (غير تابع لعميل آخر)</option>'+(crmData.customers||[])
    .map(customer=>`<option value="${escapeHtml(customer.id)}">تابع لـ: ${escapeHtml(customer.name)} - ${escapeHtml(customer.phone)}</option>`).join('');
  if([...select.options].some(option=>option.value===current))select.value=current;
}
function clearSaleNewCustomer(){
  ['saleNewCustomerName','saleNewCustomerPhone','saleNewCustomerAltPhone','saleNewCustomerArea','saleNewCustomerAddress','saleNewCustomerNotes','saleNewCustomerIdCard','saleNewCustomerTaxInvoice'].forEach(id=>{const el=document.getElementById(id);if(el)el.value='';});
  const status=document.getElementById('saleNewCustomerStatus');if(status)status.value='جديد';
  const parent=document.getElementById('saleNewCustomerParent');if(parent)parent.value='';
  if(typeof setCustomerEngineerControl==='function') setCustomerEngineerControl('saleNewCustomerEngineer','saleNewCustomerEngineerNew','');
  clearSelectedAssets('saleNewCustomerIdCard','saleNewCustomerTaxInvoice');
}
function setSaleBuyerMode(mode){
  saleBuyerState.mode=mode;
  const show=(id,visible)=>{const el=document.getElementById(id);if(el)el.hidden=!visible;};
  show('saleCustomerBox',mode==='customer');
  show('saleNewCustomerBox',mode==='new');
  show('saleLightBox',mode==='light');
  const buttons={customer:'saleBuyerRegistered',new:'saleBuyerNew',light:'saleBuyerLight'};
  Object.entries(buttons).forEach(([key,id])=>{const el=document.getElementById(id);if(el)el.className=key===mode?'fg-primary':'';});
  const label=document.getElementById('saleBuyerModeLabel');
  if(label)label.textContent=mode==='customer'
    ? 'البيع لعميل مسجل — يظهر في سجله وفواتيره'
    : mode==='new'
      ? 'عميل جديد — يتسجل في سجل العملاء وقت حفظ البيع'
      : 'مشتري بسيط — الاسم والرقم بيتسجلوا على البيع بس، من غير سجل عميل';
  if(mode==='new')renderSaleNewCustomerParents();
}
function renderSaleCustomerResults(){
  const box=document.getElementById('saleCustomerResults');if(!box)return;
  const query=document.getElementById('saleCustomerSearch').value;
  const matches=crmData.customers.map((customer,index)=>({customer,score:customerSearchScore(query,customer),index})).filter(entry=>entry.score).sort((a,b)=>a.score-b.score||a.index-b.index).slice(0,40);
  box.innerHTML=matches.length
    ? matches.map(({customer})=>`<button type="button" onclick="pickSaleCustomer('${escapeJs(customer.id)}')" class="w-full rounded-xl px-3 py-2 text-right text-sm ${customer.id===saleBuyerState.customerId?'bg-brand-100 font-black dark:bg-brand-900/40':'hover:bg-brand-50 dark:hover:bg-brand-900/20'}"><span class="font-black">${escapeHtml(customer.name)}</span> <span dir="ltr" class="text-slate-500">${escapeHtml(customer.phone||'')}</span></button>`).join('')
    : '<div class="px-3 py-2 text-sm text-slate-500">مفيش عميل مطابق — سجّله في "عميل جديد" أو اكتب مشتري بسيط.</div>';
  const selected=document.getElementById('saleCustomerSelected');
  const customer=crmCustomerById(saleBuyerState.customerId);
  if(selected)selected.textContent=customer?`العميل المختار: ${customer.name} — ${customer.phone}`:'اختار العميل من القائمة';
}
function pickSaleCustomer(id){saleBuyerState.customerId=id;document.getElementById('saleCustomerSearch').value='';renderSaleCustomerResults();}
function saleBuyerLabel(sale){
  if(sale.buyerMode==='customer'||sale.buyerMode==='new'){
    const customer=crmCustomerById(sale.customerId);
    const name=customer?.name||sale.buyerName||'عميل محذوف';
    const phone=customer?.phone||sale.buyerPhone||'';
    return `${escapeHtml(name)}${phone?` — ${escapeHtml(phone)}`:''}${sale.buyerMode==='new'?' (عميل جديد)':''}`;
  }
  const name=sale.buyerName||'اسم غير مسجل';
  return `${escapeHtml(name)}${sale.buyerPhone?` — ${escapeHtml(sale.buyerPhone)}`:''}`;
}
function renderSales(){
  if(!canAccessAdmin('inventory'))return;
  renderSaleItemOptions();renderSaleCustomerResults();
  const list=document.getElementById('saleList');if(!list)return;
  const sales=(crmData.sales||[]).slice().sort((a,b)=>String(b.date||'').localeCompare(String(a.date||'')));
  const active=sales.filter(sale=>sale.status!=='cancelled');
  list.innerHTML=`<p>${active.length} عملية بيع — إجمالي ${formatMoney(active.reduce((sum,sale)=>sum+moneyValue(sale.total),0))} | مكسب ${formatMoney(active.reduce((sum,sale)=>sum+moneyValue(sale.marginValue),0))}</p>`+(sales.length?sales.map(sale=>`<article class="fg-record"><h3>${escapeHtml(sale.itemName)} × ${formatPrice(moneyValue(sale.qty))} — ${formatMoney(sale.total)}</h3><p>${escapeHtml(sale.date||'')} · مالك المخزن ${escapeHtml(inventoryOwnerLabel(sale.owner))} · مكسب ${formatMoney(sale.marginValue)} (${formatPrice(moneyValue(sale.marginPercent))}%)${sale.basis?` · أساس ${escapeHtml(SALE_BASIS_LABELS[sale.basis]||sale.basis)}`:''}</p><p>المشتري: ${saleBuyerLabel(sale)}</p>${sale.status==='cancelled'?'<p>ملغي — الوحدات رجعت لمخزن المالك</p>':''}<div class="fg-actions">${sale.status==='cancelled'?'':`<button type="button" onclick="fillSaleForm('${escapeJs(sale.id)}')">تعديل البيع</button><button type="button" onclick="cancelSale('${escapeJs(sale.id)}')">إلغاء البيع وإرجاع الوحدات</button>`}</div></article>`).join(''):'<p>مفيش صادرات مسجلة.</p>');
}
let saleBusy=false;
async function saveSale(){
  if(saleBusy||!requireAdminAccess('inventory'))return;
  const get=id=>document.getElementById(id).value.trim();
  const itemId=get('saleItem'),owner=get('saleOwner')||'FG',date=get('saleDate');
  const qty=Math.max(1,Math.floor(moneyValue(get('saleQty')||'1'))||1);
  const unit=moneyValue(get('saleUnitPrice'));
  const item=inventoryItemById(itemId);
  const existing=saleById(get('saleId')||'');
  if(!item){toast('اختار جهاز من المخزن');return;}
  if(!date){toast('اكتب تاريخ البيع');return;}
  if(unit<0){toast('السعر لا يكون بالسالب');return;}
  const mode=saleBuyerState.mode;
  let customer=mode==='customer'?crmCustomerById(saleBuyerState.customerId):null;
  let pendingCustomer=null;
  const buyerName=get('saleBuyerName');
  const buyerPhone=get('saleBuyerPhone');
  if(mode==='customer'&&!customer){toast('اختار العميل المسجل أو حوّل لعميل جديد أو مشتري بسيط');return;}
  if(mode==='light'&&!buyerName){toast('اكتب اسم المشتري البسيط');return;}
  if(mode==='new'){
    if(!canAccessAdmin('customers')){toast('مش مسموح لك تسجل عميل جديد — اختار عميل مسجل أو مشتري بسيط');return;}
    try{pendingCustomer=await customerFromForm(saleCustomerFormFields,{id:crmId('customer')});}
    catch(err){toast(err.message||'تعذر قراءة المرفق');return;}
    const invalid=customerFormError(pendingCustomer,saleCustomerFormFields);
    if(invalid){toast(invalid.message);return;}
  }
  const available=saleAvailable(itemId,owner);
  if(qty>available){toast(`المتاح من ${inventoryOwnerLabel(owner)} ${formatPrice(available)} وحدة بس — قلل العدد`);return;}
  const cost=saleItemCost(itemId);
  const now=new Date().toISOString();
  saleBusy=true;document.getElementById('saleSave').disabled=true;const before=cloneForCloud(crmData);
  try{
    if(pendingCustomer){
      crmData.customers.unshift(pendingCustomer);
      logAudit('إضافة عميل',`${pendingCustomer.name} — ${pendingCustomer.phone}`);
      customer=pendingCustomer;
    }
    const sale={...(existing||{}),id:existing?.id||crmId('sale'),itemId,itemName:item.name,owner,qty:String(qty),unitPrice:String(unit),cost:String(cost),total:String(unit*qty),marginValue:String((unit-cost)*qty),marginPercent:String(cost>0?Math.round(((unit-cost)/cost)*10000)/100:0),basis:saleBasisValue(),customerId:customer?customer.id:'',buyerMode:mode,buyerName:mode==='light'?buyerName:(customer?.name||''),buyerPhone:mode==='light'?buyerPhone:'',date,notes:get('saleNotes'),status:'active',createdAt:existing?.createdAt||now,updatedAt:now};
    crmData.sales=crmData.sales||[];
    if(existing)crmData.sales=crmData.sales.map(entry=>entry.id===sale.id?sale:entry);
    else crmData.sales.unshift(sale);
    logAudit(existing?'تعديل صادر جهاز':'صادر جهاز',`${sale.itemName} × ${sale.qty} — ${formatMoney(sale.total)} — ${sale.owner}`);
    await saveCrmData();
    resetSaleForm();renderCrm();
    toast(pendingCustomer?(existing?'تم تعديل البيع وتسجيل العميل':'تم تسجيل العميل والبيع وخصم المخزن'):(existing?'تم تعديل البيع':'تم تسجيل البيع وخصم المخزن'));
  }catch(error){crmData=before;toast(error.message||'تعذر تسجيل البيع؛ أعد المحاولة');}
  finally{saleBusy=false;const save=document.getElementById('saleSave');if(save)save.disabled=false;}
}
async function cancelSale(id){
  if(!requireAdminAccess('inventory'))return;
  const sale=saleById(id);
  if(!sale||sale.status==='cancelled')return;
  if(!confirm(`إلغاء بيع ${sale.itemName} × ${sale.qty}؟ الوحدات هترجع لمخزن ${inventoryOwnerLabel(sale.owner)}.`))return;
  const before=cloneForCloud(crmData);const now=new Date().toISOString();
  try{
    crmData.sales=(crmData.sales||[]).map(entry=>entry.id===id?{...entry,status:'cancelled',cancelledAt:now,updatedAt:now}:entry);
    logAudit('إلغاء صادر جهاز',`${sale.itemName} × ${sale.qty} — رجعت لمخزن ${sale.owner}`);
    await saveCrmData();renderCrm();toast('تم إلغاء البيع ورجوع الوحدات للمخزن');
  }catch(error){crmData=before;toast(error.message||'تعذر إلغاء البيع');}
}
function resetSaleForm(){
  const form=document.getElementById('saleForm');if(form)form.reset();
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=value;};
  set('saleId','');set('saleDate',crmDate());set('saleQty','1');set('saleNotes','');set('saleBuyerName','');set('saleBuyerPhone','');
  clearSaleNewCustomer();
  saleBuyerState.mode='customer';saleBuyerState.customerId='';
  setSaleBuyerMode('customer');
  const save=document.getElementById('saleSave');if(save)save.textContent='تسجيل البيع وخصم المخزن';
  const cancel=document.getElementById('saleCancelEdit');if(cancel)cancel.hidden=true;
  renderSaleItemOptions();
  const basis=document.getElementById('saleBasis');if(basis)basis.value='commercial';
  applySaleBasis();
  renderSaleCustomerResults();
}
function fillSaleForm(id){
  const sale=saleById(id);if(!sale)return;
  if(sale.status==='cancelled'){toast('البيع ملغي — الوحدات رجعت للمخزن');return;}
  const set=(fieldId,value)=>{const el=document.getElementById(fieldId);if(el)el.value=value;};
  set('saleId',sale.id);set('saleItem',sale.itemId);renderSaleOwnerOptions();set('saleOwner',sale.owner);
  set('saleQty',String(moneyValue(sale.qty)||1));set('saleUnitPrice',String(moneyValue(sale.unitPrice)));set('saleDate',sale.date||crmDate());set('saleNotes',sale.notes||'');
  const basis=document.getElementById('saleBasis');if(basis)basis.value=sale.basis&&SALE_BASIS_LABELS[sale.basis]?sale.basis:'custom';
  if(sale.buyerMode==='light'){saleBuyerState.mode='light';saleBuyerState.customerId='';set('saleBuyerName',sale.buyerName||'');set('saleBuyerPhone',sale.buyerPhone||'');}
  else if(sale.buyerMode==='new'){saleBuyerState.mode='new';saleBuyerState.customerId=sale.customerId||'';set('saleBuyerName','');set('saleBuyerPhone','');}
  else{saleBuyerState.mode='customer';saleBuyerState.customerId=sale.customerId||'';set('saleBuyerName','');set('saleBuyerPhone','');}
  setSaleBuyerMode(saleBuyerState.mode);
  const save=document.getElementById('saleSave');if(save)save.textContent='حفظ تعديل البيع';
  const cancel=document.getElementById('saleCancelEdit');if(cancel)cancel.hidden=false;
  const margin=document.getElementById('saleMargin');
  if(margin&&basis&&basis.value!=='custom'){margin.value=sale.marginPercent||'0';margin.readOnly=true;}
  updateSalePreview();renderSaleCustomerResults();
  document.getElementById('saleForm').scrollIntoView({behavior:'smooth',block:'center'});
}
const beforeSalesRenderCrm=renderCrm;
renderCrm=function(){beforeSalesRenderCrm();renderSales();};
const backup=document.createElement('div');backup.className='fg-upgrade fg-backup';backup.innerHTML='<p>الصور والمستندات محفوظة على هذا الجهاز. احتفظ بنسخة احتياطية قبل تغيير الجهاز أو مسح بيانات المتصفح. لا يوجد حد لعدد الصور؛ المساحة المتاحة وحجم الملف هما الحد.</p><button type="button" onclick="exportFullCrmBackup()">تنزيل نسخة احتياطية بالصور</button>';
document.getElementById('crmCustomerNotes').after(backup);

function inventoryPricingDetails(item){
  const pricing=resolveInventoryPricing(item,DEALER_PRICE_MAP);
  if(pricing.basis==='unverified') return '<p class="text-xs text-slate-500 mt-2">سعر مسجل يدويًا — راجع السعر التجاري قبل تغيير نسبة الخصم.</p>';
  return `<p class="text-sm mt-2">السعر التجاري: <strong>${formatMoney(pricing.dealerPrice)}</strong> | ${pricing.priceRate ? `خصم ${pricing.priceRate}%` : 'بدون خصم'}</p>`;
}

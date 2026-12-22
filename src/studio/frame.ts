/**
 * The document inside the preview frame. It is served with a sandboxing policy
 * and has no origin of its own, so nothing a shop's text contains can reach
 * this app, and nothing in it can call out except for pictures and fonts.
 */
export const frameCsp = (extra = '') => `sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data: blob: ${extra}; font-src https: data: ${extra}; form-action 'none'; base-uri 'none'`;
export const FRAME_DOC = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Section preview</title><style id="css"></style><style>[data-shopify-editor-block]{cursor:pointer}[data-shopify-editor-block]:hover{outline:2px dashed #1d56b0;outline-offset:2px}</style></head><body class="shop"><div id="page"></div><script>
(function(){
  var page=document.getElementById('page'),style=document.getElementById('css'),ran={},cart=[],catalogue=[],first=true,files={};
  function total(){return cart.reduce(function(n,l){var v=catalogue.find(function(c){return c.id===l.variantId});return n+(v?v.price*l.quantity:0)},0)}
  function state(){return{item_count:cart.reduce(function(n,l){return n+l.quantity},0),total_price:total(),items:cart}}
  function answer(status,body){return Promise.resolve(new Response(JSON.stringify(body),{status:status,headers:{'Content-Type':'application/json'}}))}
  function count(){document.querySelectorAll('[data-count]').forEach(function(e){e.textContent=state().item_count})}
  window.fetch=function(url,options){
    url=String(url);
    if(/\\/cart\\/add/.test(url)){var b={};try{b=JSON.parse(options.body)}catch(e){try{b={id:options.body.get('id'),quantity:options.body.get('quantity')}}catch(x){}}
      var items=b.items||[b];
      for(var i=0;i<items.length;i++){var id=Number(items[i].id),v=catalogue.find(function(c){return c.id===id});if(!v||!v.available)return answer(422,{status:422,description:'That one is sold out.'});var l=cart.find(function(x){return x.variantId===id});l?l.quantity+=Number(items[i].quantity)||1:cart.push({variantId:id,quantity:Number(items[i].quantity)||1})}
      count();return answer(200,state())}
    if(/\\/cart(\\.js|\\/)/.test(url))return answer(200,state());
    return Promise.reject(new TypeError('The preview has no network'))};
  document.addEventListener('submit',function(e){e.preventDefault();var id=e.target.querySelector('[name="id"]');if(e.target.closest('.pdp__info')&&id){window.fetch('/cart/add.js',{body:JSON.stringify({id:id.value})}).then(function(){document.dispatchEvent(new CustomEvent('cart:refresh',{bubbles:true}))})}});
  document.addEventListener('click',function(e){var a=e.target.closest&&e.target.closest('a');if(a){e.preventDefault();var h=a.getAttribute('href')||'';if(h.length>1&&h[0]==='#'){var t=document.getElementById(h.slice(1));if(t)scrollTo(0,scrollY+t.getBoundingClientRect().top)}}
    var b=e.target.closest&&e.target.closest('[data-shopify-editor-block]');if(b){try{parent.postMessage({sw:'block',id:JSON.parse(b.dataset.shopifyEditorBlock).id},'*')}catch(x){}}});
  addEventListener('message',function(e){
    if(e.source!==parent||!e.data)return;
    if(e.data.sw==='files'){for(var n in e.data.files)files[n]=URL.createObjectURL(e.data.files[n]);return}
    if(e.data.sw!=='render')return;
    var d=e.data,html=d.html;for(var k in files)html=html.split(k).join(files[k]);catalogue=d.catalogue;cart=d.cart.map(function(l){return{variantId:l.variantId,quantity:l.quantity}});
    if(style.textContent!==d.css)style.textContent=d.css;
    page.innerHTML=html;
    if(d.js&&!ran[d.js]){ran[d.js]=1;var s=document.createElement('script');s.textContent=d.js;document.body.append(s)}
    if(first||d.focus){first=false;var el=document.getElementById('shopify-section-studio');if(el&&!d.alone&&getComputedStyle(el.firstElementChild||el).position!=='fixed')requestAnimationFrame(function(){var r=el.getBoundingClientRect();scrollTo(0,Math.max(0,scrollY+r.top-Math.max(20,(innerHeight-r.height)/2)))})}
  });
  parent.postMessage({sw:'ready'},'*');
})();
</script></body></html>`;

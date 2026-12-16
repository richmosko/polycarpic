(function(){
  // Banners by hash (#invitation-open, #offer-open, #invitation-waiting, #joined, #role-now) on the market-value form.
  // Page forms by hash: #book, #rows, #no-accounts, #no-entries; a -viewer suffix shows the viewer's text-only form.
  var PAGES=["book","rows","no-accounts","no-entries"];
  var f=function(){
    var h=location.hash.slice(1),viewer=/-viewer$/.test(h),p=h.replace(/-viewer$/,""),pg=PAGES.indexOf(p)>=0?p:"full",on=false;
    document.querySelectorAll("[data-page]").forEach(function(d){d.hidden=d.dataset.page!==pg;});
    document.querySelectorAll("[data-role]").forEach(function(e){e.hidden=e.dataset.role!==(viewer?"viewer":"manager");});
    document.querySelectorAll("[data-banner]").forEach(function(b){var m=pg==="full"&&b.dataset.banner===h;b.style.display=m?"":"none";on=on||m;});
    var n=document.querySelector(".entity-selector-name");
    if(n){n.textContent=viewer?"Family Trust":(h==="invitation-open"||h==="invitation-waiting")?"Mosko (Person)":(on?"Family Trust":"Mosko (Person)");}
    document.querySelectorAll(".avatar-popover,.more-menu").forEach(function(m){m.style.display=(on||pg!=="full")?"none":"";});
  };
  if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",f);}else{f();}
  addEventListener("hashchange",f);
})();

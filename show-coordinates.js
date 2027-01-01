// Read-only 2D map tool. The main map click handler supplies the unsnapped point.
(function () {
  "use strict";

  // EPSG 2225–2230. California NAD83 Lambert conformal conic, US survey ft.
  const zones=[[39.333333333333336, -122, 41.666666666666664, 40, "Del Norte|Humboldt|Lassen|Modoc|Plumas|Shasta|Siskiyou|Tehama|Trinity"], [37.666666666666664, -122, 39.833333333333336, 38.333333333333336, "Alpine|Amador|Butte|Colusa|El Dorado|Glenn|Lake|Mendocino|Napa|Nevada|Placer|Sacramento|Sierra|Solano|Sonoma|Sutter|Yolo|Yuba"], [36.5, -120.5, 38.43333333333333, 37.06666666666667, "Alameda|Calaveras|Contra Costa|Madera|Marin|Mariposa|Merced|Mono|San Francisco|San Joaquin|San Mateo|Santa Clara|Santa Cruz|Stanislaus|Tuolumne"], [35.333333333333336, -119, 37.25, 36, "Fresno|Inyo|Kings|Monterey|San Benito|Tulare"], [33.5, -118, 35.46666666666667, 34.03333333333333, "Kern|Los Angeles|San Bernardino|San Luis Obispo|Santa Barbara|Ventura"], [32.166666666666664, -116.25, 33.88333333333333, 32.78333333333333, "Imperial|Orange|Riverside|San Diego"]];
  function statePlane({lat,lng},county) {
    const index=zones.findIndex(z=>z[4].split("|").includes(county));
    if (index<0) return null;
    const [p0,l0,p1,p2]=zones[index],rad=Math.PI/180;
    const f=1/298.257222101,e=Math.sqrt(f*(2-f));
    const m=p=>Math.cos(p*rad)/Math.sqrt(1-(e*Math.sin(p*rad))**2);
    const t=p=>{
      const v=e*Math.sin(p*rad);
      return Math.tan(Math.PI/4-p*rad/2)/Math.pow((1-v)/(1+v),e/2);
    };
    const n=Math.log(m(p1)/m(p2))/Math.log(t(p1)/t(p2));
    const rho=p=>6378137*m(p1)/n*Math.pow(t(p)/t(p1),n);
    const theta=n*(lng-l0)*rad,r=rho(lat),usFt=3937/1200;
    return {zone:index+1,easting:(2000000.0001016+r*Math.sin(theta))*usFt,
      northing:(500000.0001016+rho(p0)-r*Math.cos(theta))*usFt};
  }
  window.CAStatePlane=statePlane;
  const create = L.DomUtil.create;
  const control = L.control({ position: "topleft" });
  const bar = create("div", "leaflet-bar nm-coordinate-tool");
  const toggle = create("button", "", bar);
  toggle.id = "nmCoordinatesButton";
  toggle.type = "button";
  toggle.textContent = "Show coordinates";
  toggle.title = "Click a map point to see WGS 84 coordinates, California State Plane and section calls. Turn off to clear.";
  toggle.setAttribute("aria-pressed", "false");
  control.onAdd = () => bar;
  control.addTo(map);

  const readout = create("output", "nm-coordinate-readout");
  readout.setAttribute("aria-label", "Coordinates at the selected map point");
  readout.setAttribute("aria-atomic", "true");
  for (const el of [bar, readout]) {
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.on(el, "click", L.DomEvent.stopPropagation);
  }
  L.DomEvent.disableScrollPropagation(readout);
  L.DomEvent.on(readout, "pointerdown", L.DomEvent.stopPropagation);

  // Like Measure, a non-interactive pane follows pans without changing layers.
  const pane = map.createPane("nmCoordinates");
  pane.classList.add("nm-coordinate-pane", "leaflet-zoom-hide");
  const pin = create("div", "nm-coordinate-pin");
  pin.setAttribute("aria-hidden", "true");
  let point;
  function draw() {
    const p = map.project(point).subtract(map.getPixelOrigin());
    L.DomUtil.setPosition(pin, p);
    // Anchor the card above the scale, below the Measure grips. Switch
    // corners if the pin would be covered, without panning the map.
    const at = map.layerPointToContainerPoint(p), size = map.getSize();
    const width = Math.min(342, size.x - 20);
    readout.style.width = width + "px";
    const top = size.y - readout.offsetHeight - 54;
    const left = at.x < width + 28 && at.y > top - 16 ? size.x - width - 10 : 10;
    L.DomUtil.setPosition(readout, map.containerPointToLayerPoint([left, top]));
  }

  const feet = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function group(title, values) {
    const block = create("span", "nm-coordinate-group", readout);
    create("strong", "", block).textContent = title;
    for (const [label, value] of values) {
      const cell = create("span", "", block);
      cell.textContent = label + " ";
      create("b", "", cell).textContent = value;
    }
  }

  function show(ll) {

    if (selected) clearCard();
    point=ll;
    const geo=window.NMManualPLSS,county=geo.countyAt(point),sp=statePlane(point,county);
    const section=geo.sectionAt(point);
    readout.replaceChildren();
    group("WGS 84 · Decimal degrees", [
      ["Latitude",point.lat.toFixed(7)+"°"],["Longitude",point.lng.toFixed(7)+"°"]
    ]);
    if (sp) group(`NAD 83 · California State Plane, Zone ${sp.zone} · US survey feet (approximate)`,[
      ["Easting",feet.format(sp.easting)],["Northing",feet.format(sp.northing)]
    ]);
    else group("State Plane · CHECK · "+(isOn("county")?"no mapped county for zone":"turn on County boundaries for zone"),[]);
    if (section) {
      const {ul,meridian,section:number,township,range}=section;
      const where=[meridian,"Section "+number,"T"+township,"R"+range,county&&county+" County"].filter(Boolean).join(" · ");
      if (ul) group(`PLSS estimate · ${ul} · ${where}`, ["fnl","fsl","fel","fwl"].map(k=>[k.toUpperCase(),section[k].toLocaleString("en-US")+" ft"]));
      else group("PLSS · "+where+" · CHECK · calls unavailable on partial or ambiguous section",[]);
    } else {
      const town=isOn("township")?gridAtPoint(point)?.name:"";
      group("PLSS · "+(town?town+" · ":"")+"CHECK · "+(isOn("section")?"no mapped section here":"turn on Section grid and Production for calls"),[]);
    }
    if (!pin.parentNode) {
      pane.append(pin, readout);
      map.on("zoom viewreset move", draw);
    }
    draw();
  }

  // Do not retain visible calls or agency information when their layer goes off.
  document.addEventListener("change",e=>{
    if(point && e.target.matches("#lyCounty,#lyProduction,[name=grid]"))show(point);
  });
  toggle.addEventListener("click", () => {
    const on = !nmCoordinateClick;
    nmCoordinateClick = on ? show : null;
    toggle.setAttribute("aria-pressed", String(on));
    stopHover();
    if (!on) {
      map.off("zoom viewreset move", draw);
      point = null;
      pin.remove();
      readout.remove();
      readout.replaceChildren();
    }
  });
})();

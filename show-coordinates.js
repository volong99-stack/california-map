// Read-only 2D map tool. The main map click handler supplies the unsnapped point.
(function () {
  "use strict";

  const create = L.DomUtil.create;
  const control = L.control({ position: "topleft" });
  const bar = create("div", "leaflet-bar nm-coordinate-tool");
  const toggle = create("button", "", bar);
  toggle.id = "nmCoordinatesButton";
  toggle.type = "button";
  toggle.textContent = "Show coordinates";
  toggle.title = "Click a map point to see WGS 84 coordinates and the PLSS grid reference. Turn off to clear.";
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
    if (window.NMClickPanelUI?.status().open) window.NMClickPanelUI.hide();
    point = ll;

    const section = gridAtPoint(point);
    readout.replaceChildren();
    group("WGS 84 · Decimal degrees", [
      ["Latitude", point.lat.toFixed(7) + "°"], ["Longitude", point.lng.toFixed(7) + "°"]
    ]);
    group("BLM survey grid", [["Location",section?.name || "No visible survey cell at this point"]]);
    if (!pin.parentNode) {
      pane.append(pin, readout);
      map.on("zoom viewreset move", draw);
    }
    draw();
  }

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

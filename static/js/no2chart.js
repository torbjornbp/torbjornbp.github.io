// NO2 time series charts. The static image in the markup stays if anything fails.
(function () {
  "use strict";
  var BLUE = "#257de0", ORANGE = "#f47230", INK = "#666";
  var STEP = 10, WINDOW = 90; // 10-second samples, 90 samples = 15 minutes

  function seconds(text) {
    var p = text.split(":").map(Number);
    return p[0] * 3600 + p[1] * 60 + (p[2] || 0);
  }
  function date(s) { return new Date(s * 1000); }
  var clock = d3.utcFormat("%H:%M:%S"), hourMinute = d3.utcFormat("%H:%M");

  function parse(csv) {
    var rows = d3.csvParse(csv, function (d) {
      return { s: seconds(d.time), value: +d.no2_ppm, note: d.note || "" };
    });
    // A row with a note is a single reported value, not part of the 10-second log:
    // it is plotted as a point and left out of the line and the averages.
    var peaks = rows.filter(function (row) { return row.note; });
    peaks.forEach(function (row) { row.t = date(row.s); row.average = NaN; });
    rows = rows.filter(function (row) { return !row.note; });
    var out = [], sum = 0;
    rows.forEach(function (row, i) {
      row.t = date(row.s);
      sum += row.value;
      if (i >= WINDOW) sum -= rows[i - WINDOW].value;
      // Only average complete windows: never across missing samples.
      var full = i >= WINDOW - 1 && row.s - rows[i - WINDOW + 1].s === (WINDOW - 1) * STEP;
      row.average = full ? sum / WINDOW : NaN;
      if (i && row.s - rows[i - 1].s > STEP) {
        out.push({ t: date(rows[i - 1].s + STEP), value: NaN, average: NaN });
      }
      out.push(row);
    });
    out.peaks = peaks;
    return out;
  }

  function legendItem(label, style) {
    var item = document.createElement("span");
    item.style.cssText = "display:inline-flex;align-items:center;gap:0.4em;margin-right:1.2em";
    var key = document.createElement("span");
    key.style.cssText = "display:inline-block;width:1.2em;" + style;
    item.append(key, label);
    return item;
  }

  function build(figure, data) {
    var peaks = data.peaks;
    var spike = d3.max(peaks, function (d) { return d.value; }) || 0;
    var off = (figure.dataset.off || "").split(",").filter(Boolean).map(function (range) {
      var p = range.split("-");
      return { from: date(seconds(p[0])), to: date(seconds(p[1])) };
    });
    var ceiling = +figure.dataset.ceiling || 0;
    var zoomed = false;
    // Numbered notes come from the list in the markup, which also shows without JavaScript.
    var notes = Array.prototype.map.call(figure.querySelectorAll("ol.no2chart-notes li"), function (li, i) {
      var s = seconds(li.dataset.time);
      var near = data.concat(data.peaks).filter(function (d) {
        return !isNaN(d.value) && Math.abs(d.t / 1000 - s) <= 30;
      });
      return { t: date(s), n: String(i + 1), value: d3.max(near, function (d) { return d.value; }) || 0 };
    });

    // A log shorter than 15 minutes has no complete window to average.
    var hasAverage = data.some(function (d) { return !isNaN(d.average); });
    var highest = d3.max(data, function (d) { return d.value; });

    var legend = document.createElement("div");
    legend.style.cssText = "font-size:var(--font-size-small);line-height:var(--line-height)";
    legend.append(
      legendItem("NO₂, 10-second readings", "height:2px;background:" + BLUE)
    );
    if (hasAverage) legend.append(legendItem("Average of the previous 15 minutes", "height:3px;background:" + ORANGE));
    if (spike) legend.append(legendItem("Single peak value from the report",
      "height:0.6em;width:0.6em;border-radius:50%;background:" + BLUE));
    if (off.length) legend.append(legendItem("Ventilation off", "height:0.9em;background:#e8e8e8"));

    var plot = document.createElement("div");
    var controls = document.createElement("div");
    controls.style.cssText = "font-size:var(--font-size-small)";
    if (spike) {
      var label = document.createElement("label");
      var box = document.createElement("input");
      box.type = "checkbox";
      box.addEventListener("change", function () { zoomed = box.checked; draw(); });
      label.append(box, " Zoom in on the rest of the day");
      controls.append(label);
    }

    function draw() {
      var width = figure.clientWidth || 640;
      var top = spike && !zoomed ? Math.ceil(spike + 0.5) : Math.max(1.3, highest * 1.1);
      var marks = [
        Plot.rect(off, { x1: "from", x2: "to", y1: 0, y2: top, fill: "#e8e8e8", fillOpacity: 0.7 }),
        Plot.ruleY([0]),
        Plot.ruleY([0.5, 1], { stroke: INK, strokeDasharray: "5,4" }),
        Plot.text([0.5, 1], {
          y: function (d) { return top > 4 ? d + (d === 1 ? 0.25 : -0.25) : d; }, frameAnchor: figure.dataset.labels || "right", fill: INK,
          dy: top > 4 ? 0 : -7,
          stroke: "white", strokeWidth: 3,
          text: function (d) { return d === 1 ? "1 ppm: 15-minute limit" : "0.5 ppm: 8-hour limit"; }
        }),
        Plot.lineY(data, { x: "t", y: "value", stroke: BLUE, strokeWidth: 1.5 }),
        Plot.lineY(data, { x: "t", y: "average", stroke: ORANGE, strokeWidth: 2.5 })
      ];
      // A ceiling (such as the OSHA limit) is drawn dotted, and only when it is on the axis.
      if (ceiling && ceiling < top) {
        marks.push(
          Plot.ruleY([ceiling], { stroke: INK, strokeWidth: 1.5, strokeDasharray: "1.5,3" }),
          Plot.text([ceiling], {
            y: function (d) { return d; }, frameAnchor: "right", dy: -7, fill: INK,
            stroke: "white", strokeWidth: 3,
            text: function (d) { return d + " ppm: US ceiling (OSHA)"; }
          })
        );
      }
      if (spike) {
        // Above the top of the zoomed axis, pin the marker to the edge and say so.
        var height = function (d) { return Math.min(d.value, top - 0.06); };
        if (!zoomed) {
          marks.push(Plot.ruleX(peaks, { x: "t", y1: 0, y2: "value", stroke: BLUE, strokeDasharray: "2,3" }));
        }
        marks.push(
          Plot.dot(peaks, { x: "t", y: height, symbol: zoomed ? "triangle" : "circle", r: 5, fill: BLUE }),
          Plot.text(peaks, {
            x: "t", y: height, dx: 9, textAnchor: "start", stroke: "white", strokeWidth: 3, fill: "#000",
            text: function (d) {
              return d.value + " ppm at " + hourMinute(d.t) + (zoomed ? " (off scale)" : "");
            }
          })
        );
      }
      if (notes.length) {
        // Marker above the point; for a point pinned at the top edge, below it instead.
        var inside = notes.filter(function (d) { return d.value < top - 0.06; });
        var edge = notes.filter(function (d) { return d.value >= top - 0.06; });
        [[inside, 0, -17], [edge, 0, 17]].forEach(function (group) {
          var options = { x: "t", y: function (d) { return Math.min(d.value, top - 0.06); }, dx: group[1], dy: group[2] };
          marks.push(
            Plot.dot(group[0], Object.assign({ r: 8, fill: "white", stroke: INK }, options)),
            Plot.text(group[0], Object.assign({ text: "n", fill: "#000", fontWeight: "bold" }, options))
          );
        });
      }
      var readings = data.filter(function (d) { return !isNaN(d.value); }).concat(peaks);
      marks.push(
        Plot.ruleX(readings, Plot.pointerX({ x: "t", stroke: INK })),
        Plot.dot(readings, Plot.pointerX({ x: "t", y: function (d) { return Math.min(d.value, top - 0.06); }, fill: BLUE, r: 4 })),
        Plot.tip(readings, Plot.pointerX({
          x: "t", y: function (d) { return Math.min(d.value, top - 0.06); },
          title: function (d) {
            if (d.note) return d.value.toFixed(1) + " ppm\nPeak from the report,\n08:27-08:28";
            return clock(d.t) + "\nReading: " + d.value.toFixed(2) + " ppm\n15-minute average: " +
              (isNaN(d.average) ? "not available" : d.average.toFixed(2) + " ppm");
          }
        }))
      );
      plot.replaceChildren(Plot.plot({
        width: width,
        height: Math.max(260, Math.round(width * 0.45)),
        marginLeft: 40,
        style: { fontFamily: "inherit", fontSize: "12px", overflow: "visible" },
        ariaLabel: figure.dataset.label,
        x: { type: "utc", label: null, ticks: width < 500 ? 3 : 8, tickFormat: hourMinute },
        y: { domain: [0, top], label: "NO₂ (ppm)", grid: true },
        marks: marks
      }));
    }

    var fallback = figure.querySelector("img");
    figure.dataset.label = fallback.alt;
    var wrapper = document.createElement("div");
    wrapper.append(legend, plot, controls);
    var list = figure.querySelector("ol.no2chart-notes");
    if (list) wrapper.append(list);
    fallback.replaceWith(wrapper);
    var last = 0;
    new ResizeObserver(function () {
      if (figure.clientWidth !== last) { last = figure.clientWidth; draw(); }
    }).observe(figure);
    draw();
  }

  document.querySelectorAll("figure.no2chart").forEach(function (figure) {
    figure.style.margin = "1em 0";
    fetch(figure.dataset.src)
      .then(function (response) {
        if (!response.ok) throw new Error(response.status);
        return response.text();
      })
      .then(function (csv) { build(figure, parse(csv)); })
      .catch(function (error) { console.error("no2chart:", error); });
  });
})();

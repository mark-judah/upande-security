import React, { useEffect, useMemo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { SosShape } from '@/lib/api/sosAlert';
import { COLORS, fontFamily, fontSize, spacing } from '@/src/core/theme';

type Pt = { lat: number; lng: number };
type Checkpoint = { name: string; latitude?: number; longitude?: number };
type Props = {
  target: Pt | null;
  me: Pt | null;
  label: string;
  shapes: SosShape[];
  checkpoints?: Checkpoint[];
};

/**
 * Responder map: the guard in trouble (pulsing red), this phone (blue dot), a
 * dashed line between, and the mapped farm features around them (the one the
 * guard is inside outlined in red and named). Satellite by default - farm
 * blocks read better than on a street map. Updates are pushed into the page,
 * never reloading it, so a responder who zoomed in keeps their view; "Centre"
 * fits both points again.
 */
export function SosResponderMap({ target, me, label, shapes, checkpoints }: Props) {
  const ref = useRef<WebView>(null);
  const ready = useRef(false);
  const html = useMemo(() => HTML, []);
  const payload = JSON.stringify({ target, me, label, shapes, checkpoints: checkpoints ?? [] });

  useEffect(() => {
    if (ready.current) ref.current?.injectJavaScript(`window.upd(${payload});true;`);
  }, [payload]);

  if (!target) {
    return (
      <View style={[s.wrap, s.empty]}>
        <Text style={s.emptyText}>No location received with this alert</Text>
      </View>
    );
  }
  return (
    <View style={s.wrap}>
      <WebView
        ref={ref}
        source={{ html }}
        style={s.web}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        androidLayerType="hardware"
        onLoadEnd={() => {
          ready.current = true;
          ref.current?.injectJavaScript(`window.upd(${payload});true;`);
        }}
        renderError={() => (
          <View style={s.empty}>
            <Text style={s.emptyText}>Map failed to load</Text>
          </View>
        )}
        onError={() => {}}
        onRenderProcessGone={() => {}}
      />
    </View>
  );
}

const HTML = `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
<style>html,body,#map{height:100%;margin:0;padding:0;background:#222}
.pulse{width:22px;height:22px;border-radius:11px;background:#EF4444;border:3px solid #fff;animation:p 1.5s infinite}
@keyframes p{0%{box-shadow:0 0 0 0 rgba(239,68,68,.7)}70%{box-shadow:0 0 0 22px rgba(239,68,68,0)}100%{box-shadow:0 0 0 0 rgba(239,68,68,0)}}
.me{width:16px;height:16px;border-radius:8px;background:#2563EB;border:3px solid #fff;box-shadow:0 0 6px rgba(0,0,0,.5)}
.cp{width:10px;height:10px;border-radius:5px;background:#F59E0B;border:2px solid #fff}
.lbl{background:rgba(0,0,0,.65);color:#fff;border:0;box-shadow:none;font:600 11px sans-serif;padding:1px 5px}
.lbl:before{display:none}
.lblIn{background:#DC2626}
#c{position:absolute;right:10px;bottom:10px;z-index:999;background:#fff;border-radius:6px;padding:8px 10px;font:600 13px sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.4)}
#l{position:absolute;right:10px;top:10px;z-index:999;background:#fff;border-radius:6px;padding:6px 8px;font:600 12px sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.4)}
</style></head><body><div id="map"></div><div id="c">Centre</div><div id="l">Street</div><script>
var map=L.map('map',{zoomControl:false}).setView([0,0],2);
var sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:20,maxNativeZoom:18});
var osm=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:20,maxNativeZoom:19});
sat.addTo(map);var onSat=true;
document.getElementById('l').onclick=function(){if(onSat){map.removeLayer(sat);osm.addTo(map);this.innerText='Satellite'}else{map.removeLayer(osm);sat.addTo(map);this.innerText='Street'}onSat=!onSat};
var feat=L.layerGroup().addTo(map),tgt=null,me=null,line=null,fitted=false,last={},shapesKey='';
function fit(){var pts=[];if(last.target)pts.push([last.target.lat,last.target.lng]);if(last.me)pts.push([last.me.lat,last.me.lng]);
 if(pts.length==1)map.setView(pts[0],18);else if(pts.length==2)map.fitBounds(pts,{padding:[50,50],maxZoom:19});}
document.getElementById('c').onclick=fit;
window.upd=function(d){try{last=d;
 var k=JSON.stringify(d.shapes.map(function(s){return s.name+s.inside}))+d.checkpoints.length;
 if(k!==shapesKey){shapesKey=k;feat.clearLayers();
  d.shapes.forEach(function(s){(s.geometries||[]).forEach(function(g){
   var lay=L.geoJSON(g,{style:{color:s.inside?'#EF4444':(s.colour||'#FBBF24'),weight:s.inside?4:2,fillOpacity:s.inside?0.25:0.08},
    pointToLayer:function(f,ll){return L.circleMarker(ll,{radius:5,color:s.colour||'#FBBF24'})}});
   lay.bindTooltip(s.name,{permanent:s.inside||s.distance_m<=120,direction:'center',className:'lbl'+(s.inside?' lblIn':'')});
   feat.addLayer(lay);});});
  d.checkpoints.forEach(function(c){if(c.latitude&&c.longitude){var m=L.marker([c.latitude,c.longitude],{icon:L.divIcon({className:'',html:'<div class="cp"></div>',iconSize:[10,10]})});m.bindTooltip(c.name,{permanent:true,direction:'right',className:'lbl'});feat.addLayer(m);}});
 }
 if(d.target){var t=[d.target.lat,d.target.lng];if(!tgt){tgt=L.marker(t,{icon:L.divIcon({className:'',html:'<div class="pulse"></div>',iconSize:[22,22]}),zIndexOffset:1000}).addTo(map).bindTooltip(d.label,{permanent:true,direction:'top',offset:[0,-12],className:'lbl lblIn'});}else tgt.setLatLng(t);}
 if(d.me){var m2=[d.me.lat,d.me.lng];if(!me){me=L.marker(m2,{icon:L.divIcon({className:'',html:'<div class="me"></div>',iconSize:[16,16]}),zIndexOffset:900}).addTo(map).bindTooltip('You',{direction:'bottom',className:'lbl'});}else me.setLatLng(m2);}
 if(d.me&&d.target){var ll=[[d.me.lat,d.me.lng],[d.target.lat,d.target.lng]];if(!line)line=L.polyline(ll,{color:'#fff',weight:3,dashArray:'8 8'}).addTo(map);else line.setLatLngs(ll);}
 if(!fitted&&d.target&&(d.me||!fitted)){fit();if(d.me)fitted=true;}
}catch(e){}};
</script></body></html>`;

const s = StyleSheet.create({
  wrap: { flex: 1, overflow: 'hidden', backgroundColor: '#222' },
  web: { flex: 1, backgroundColor: 'transparent' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  emptyText: { fontFamily: fontFamily.medium, fontSize: fontSize.sm, color: COLORS.textMuted },
});

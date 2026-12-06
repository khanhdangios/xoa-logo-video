import {
  Input, BlobSource, MP4, CanvasSink, CanvasSource, Output, Mp4OutputFormat,
  BufferTarget, EncodedAudioPacketSource, EncodedPacketSink, canEncodeVideo,
} from './mediabunny.mjs';
import { calibrate, repair } from './repair.mjs';

const $ = id => document.getElementById(id);
const el = Object.fromEntries([...document.querySelectorAll('[id]')].map(node => [node.id,node]));
const preview = el.preview.getContext('2d');
const state = { file: null, input: null, previewId: 0, loadId: 0, busy: false, url: null };
const maxSize = 200 * 1024 * 1024;
const timeLabel = seconds => {
  const minutes = Math.floor(seconds / 60);
  return minutes + ':' + (seconds - minutes*60).toFixed(2).padStart(5, '0');
};

function resetOutput() {
  if (state.url) URL.revokeObjectURL(state.url);
  state.url = null;
  el['output-player'].removeAttribute('src');
  el['output-player'].load();
  el.result.hidden = el.download.hidden = true;
  el.progress.hidden = true;
}

function placeBox() {
  const {videoWidth, videoHeight, x, y} = state;
  if (!videoWidth) return;
  const diameter = Number(el.width.value);
  el.size.value = diameter + ' px';
  Object.assign(el.region.style, {
    width: diameter / videoWidth * 100 + '%', height: diameter / videoHeight * 100 + '%',
    left: (x - diameter/2) / videoWidth * 100 + '%', top: (y - diameter/2) / videoHeight * 100 + '%',
  });
}

function defaultBox() {
  state.x = Math.round(state.videoWidth - state.videoHeight*(180/1080));
  state.y = Math.round(state.videoHeight*(900/1080));
  el.width.value = Math.round(state.videoHeight*(72/1080));
  placeBox();
}

async function showFrame() {
  const frameId = ++state.previewId;
  const t = Number(el.time.value);
  el.clock.value = timeLabel(t);
  const frame = await state.sink.getCanvas(Math.min(state.end-.0001, state.start+t));
  if (frame && frameId === state.previewId) preview.drawImage(frame.canvas,0,0);
}

async function load(file) {
  if (!file || state.busy) return;
  const loadId = ++state.loadId;
  if (file.size > maxSize) { el.status.textContent = 'Video vượt giới hạn 200 MB.'; return; }
  const input = new Input({formats:[MP4], source:new BlobSource(file)});
  el.status.textContent = 'Đang mở video…';
  try {
    if (typeof VideoDecoder === 'undefined' || typeof VideoEncoder === 'undefined') {
      throw new Error('Trình duyệt chưa hỗ trợ xử lý video. Hãy thử Chrome hoặc Edge bản mới.');
    }
    const track = await input.getPrimaryVideoTrack();
    if (!track || !await track.canDecode()) throw new Error('Hãy chọn video MP4 có định dạng mà trình duyệt hỗ trợ.');
    const sink = new CanvasSink(track, {poolSize:2});
    const start = Math.max(0, await track.getFirstTimestamp());
    const end = await track.computeDuration();
    const initial = Math.min(end-.0001,start+.42);
    const frame = await sink.getCanvas(initial);
    if (!frame || end <= start) throw new Error('Video không có khung hình đọc được.');
    if (loadId !== state.loadId) { input.dispose(); return; }
    state.previewId++;
    state.input?.dispose();
    resetOutput();
    const {width:videoWidth,height:videoHeight} = frame.canvas;
    Object.assign(state,{input,track,sink,start,end,file,videoWidth,videoHeight,reference:initial});
    el.preview.width = videoWidth;
    el.preview.height = videoHeight;
    preview.drawImage(frame.canvas,0,0);
    el.time.max = Math.max(0,end-start-.0001);
    el.time.value = initial-start;
    el.clock.value = el.reference.value = timeLabel(initial-start);
    el.width.min = Math.max(8,Math.round(videoHeight*.014));
    el.width.max = Math.max(40,Math.round(Math.min(videoHeight,videoWidth)*.22));
    defaultBox();
    el.filename.textContent = file.name;
    el.metadata.textContent = videoWidth + ' × ' + videoHeight;
    el.status.textContent = '';
    el.drop.hidden = true;
    el.editor.hidden = false;
    el.settings.disabled = false;
  } catch (error) {
    input.dispose();
    if (loadId === state.loadId) el.status.textContent = error.message;
  }
}

function patchBounds() {
  const radius = Number(el.width.value) / 2;
  const padding = Math.ceil(radius*1.56);
  const {x,y,videoWidth,videoHeight} = state;
  const left=Math.max(0,x-padding), top=Math.max(0,y-padding);
  const right=Math.min(videoWidth,x+padding), bottom=Math.min(videoHeight,y+padding);
  if (x-radius<0 || y-radius<0 || x+radius>videoWidth || y+radius>videoHeight) {
    throw new Error('Đặt vùng chọn sao cho toàn bộ logo nằm trong khung hình.');
  }
  return {left,top,width:right-left,height:bottom-top,x:x-left,y:y-top,radius};
}

async function render() {
  if (state.busy || !state.input) return;
  state.busy = true;
  el.settings.disabled = el.replace.disabled = el.position.disabled = el.time.disabled = true;
  resetOutput();
  el.progress.value = 0;
  el.progress.hidden = false;
  el.status.textContent = 'Đang lấy mẫu vùng logo…';
  let output;
  try {
    const box = patchBounds();
    const {left,top,width,height} = box;
    const patch = new OffscreenCanvas(width,height);
    const patchContext = patch.getContext('2d',{willReadFrequently:true});
    const readPatch = canvas => {
      patchContext.drawImage(canvas,left,top,width,height,0,0,width,height);
      return patchContext.getImageData(0,0,width,height);
    };
    const sample = await state.sink.getCanvas(state.reference);
    const model = calibrate(readPatch(sample.canvas).data,width,height,box.x,box.y,box.radius);
    const target = new BufferTarget();
    const canvas = new OffscreenCanvas(state.videoWidth,state.videoHeight);
    const context = canvas.getContext('2d',{alpha:false});
    if (!await canEncodeVideo('avc',{width:canvas.width,height:canvas.height})) {
      throw new Error('Thiết bị này chưa hỗ trợ xuất MP4 H.264 ở độ phân giải gốc. Hãy thử Chrome hoặc Edge trên máy tính khác.');
    }
    output = new Output({format:new Mp4OutputFormat({fastStart:'in-memory'}),target});
    const video = new CanvasSource(canvas,{codec:'avc',bitrate:Math.max(2_000_000,Math.round(canvas.width*canvas.height*4))});
    output.addVideoTrack(video);
    const audio = [];
    for (const track of await state.input.getAudioTracks()) {
      if (await track.getCodec() !== 'aac') throw new Error('Bản này giữ nguyên tiếng AAC trong MP4. Hãy chọn video có tiếng AAC.');
      const config = await track.getDecoderConfig();
      if (!config) throw new Error('Không đọc được thông tin âm thanh gốc.');
      const source = new EncodedAudioPacketSource('aac');
      output.addAudioTrack(source);
      audio.push({source,track,config});
    }
    await output.start();
    const encodeAudio = Promise.all(audio.map(async ({source,track,config}) => {
      let first = true;
      for await (const packet of new EncodedPacketSink(track).packets()) {
        await source.add(packet, first ? {decoderConfig:config} : undefined);
        first = false;
      }
      source.close();
    }));
    // Surface audio failures even if they arrive while a video frame is encoding.
    encodeAudio.catch(() => {});
    let frameCount = 0;
    for await (const frame of state.sink.canvases()) {
      const pixels = readPatch(frame.canvas);
      repair(pixels.data,model);
      context.drawImage(frame.canvas,0,0);
      context.putImageData(pixels,left,top);
      await video.add(frame.timestamp,frame.duration);
      if (++frameCount % 4 === 0) {
        el.progress.value = Math.min(.99,(frame.timestamp-state.start)/(state.end-state.start));
        el.status.textContent = 'Đang xử lý · ' + Math.floor(el.progress.value*100) + '%';
        await new Promise(resolve => setTimeout(resolve,0));
      }
    }
    video.close();
    await encodeAudio;
    await output.finalize();
    state.url = URL.createObjectURL(new Blob([target.buffer],{type:'video/mp4'}));
    el.download.href = state.url;
    el.download.download = state.file.name.replace(/\.mp4$/i,'') + '_da_xoa_logo.mp4';
    el['output-player'].src = state.url;
    el.result.hidden = el.download.hidden = false;
    el.progress.value = 1;
    el.status.textContent = 'Đã xử lý ' + frameCount + ' khung hình.';
  } catch (error) {
    if (output && ['pending','started'].includes(output.state)) await output.cancel().catch(() => {});
    el.progress.hidden = true;
    el.status.textContent = error.message || 'Không thể xử lý video này.';
  } finally {
    state.busy = false;
    el.settings.disabled = el.replace.disabled = el.position.disabled = el.time.disabled = false;
  }
}

el.file.addEventListener('change',event => {
  load(event.target.files[0]);
  event.target.value = '';
});
el.replace.addEventListener('click',() => el.file.click());
for (const type of ['dragenter','dragover','dragleave','drop']) {
  el.drop.addEventListener(type,event => {
    event.preventDefault();
    el.drop.classList.toggle('dragover',type==='dragenter'||type==='dragover');
    if (type==='drop') load(event.dataTransfer.files[0]);
  });
}
el.position.addEventListener('click', event => {
  if (!event.detail || state.busy) return;
  const rect = el.position.getBoundingClientRect();
  state.x = Math.round((event.clientX-rect.left)/rect.width*state.videoWidth);
  state.y = Math.round((event.clientY-rect.top)/rect.height*state.videoHeight);
  placeBox();
});
el.position.addEventListener('keydown',event => {
  const movement = {ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
  if (!movement || state.busy) return;
  event.preventDefault();
  state.x = Math.max(0,Math.min(state.videoWidth,state.x+movement[0]));
  state.y = Math.max(0,Math.min(state.videoHeight,state.y+movement[1]));
  placeBox();
});
el.width.addEventListener('input',placeBox);
el.reset.addEventListener('click',defaultBox);
el.time.addEventListener('input',() => showFrame().catch(error => { el.status.textContent = error.message; }));
$('set-reference').addEventListener('click',() => {
  state.reference = Math.min(state.end-.0001,state.start+Number(el.time.value));
  el.reference.value = timeLabel(Number(el.time.value));
});
el.process.addEventListener('click',render);

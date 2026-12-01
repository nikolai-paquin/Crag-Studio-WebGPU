import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { build, defaults } from '@crag/core';
import { encodeJPEG, encodePNG, exportGLB, readGLB } from '@crag/export';

const recipe = { ...defaults('boulder'), id: 'test-stone', name: 'Test stone', form: { width: 0.6, height: 0.4, depth: 0.5, bury: 0.05 }, fabric: { ...defaults('boulder').fabric, beds: 0.15, jointA: 0.25, jointB: 0.3 } };
const rock = build(recipe);

describe('exportGLB', () => {
  it('fits a file to a size when asked, by writing its pictures at a lower quality, and is untouched when it fits already', async () => {
    const plain = await exportGLB(rock, recipe), roomy = await exportGLB(rock, recipe, { most: plain.glb.length + 1 }), tight = await exportGLB(rock, recipe, { most: Math.floor(plain.glb.length * 0.85) });
    expect(plain.quality).toBe(84); expect(roomy.quality).toBe(84); expect(roomy.glb.length).toBe(plain.glb.length);
    expect(tight.quality).toBeLessThan(84); expect(tight.glb.length).toBeLessThan(plain.glb.length);
    expect(readGLB(tight.glb).json.images.length).toBe(readGLB(plain.glb).json.images.length);
  });
  it('writes a glTF 2.0 binary with four levels, each with its mesh and four pictures', async () => {
    const { glb, levels, pictures } = await exportGLB(rock, recipe), { json, bin } = readGLB(glb);
    expect(levels.map((l) => l.level)).toEqual([0, 1, 2, 3]);
    expect(pictures).toBe(16);
    expect(json.asset.version).toBe('2.0');
    expect(json.extensionsUsed).toEqual(['MSFT_lod', 'KHR_mesh_quantization']);
    expect(json.scenes[0].nodes).toEqual([0]);
    expect(json.nodes[0].name).toBe('test-stone');
    expect(json.nodes[0].extras.recipe.id).toBe('test-stone');
    expect(json.nodes[0].children).toEqual([1]);
    expect(json.nodes[1].extensions.MSFT_lod.ids).toEqual([2, 3, 4]);
    expect(json.meshes.length).toBe(4);
    json.meshes.forEach((m: any, i: number) => {
      const p = m.primitives[0], level = rock.pieces[0].levels[i];
      expect(Object.keys(p.attributes).sort()).toEqual(['NORMAL', 'POSITION', 'TANGENT', 'TEXCOORD_0']);
      expect(json.accessors[p.indices].count).toBe(level.triangles * 3);
      expect(json.accessors[p.attributes.POSITION].count).toBe(level.positions.length / 3);
      expect(json.accessors[p.attributes.POSITION].min.length).toBe(3);
      const mat = json.materials[p.material];
      expect(mat.pbrMetallicRoughness.metallicRoughnessTexture.index).toBe(mat.occlusionTexture.index);
      expect(mat.extras.crag.heightRange).toBeGreaterThan(0);
      for (const t of [mat.pbrMetallicRoughness.baseColorTexture.index, mat.normalTexture.index, mat.occlusionTexture.index, mat.extras.crag.height.index]) {
        const image = json.images[json.textures[t].source], view = json.bufferViews[image.bufferView];
        expect(image.mimeType).toBe('image/jpeg');
        // (a JPEG starts with FF D8 and ends with FF D9)
        expect([bin[view.byteOffset], bin[view.byteOffset + 1]]).toEqual([0xff, 0xd8]);
        expect([bin[view.byteOffset + view.byteLength - 2], bin[view.byteOffset + view.byteLength - 1]]).toEqual([0xff, 0xd9]);
      }
    });
    // (the positions are whole numbers; read back with the node's scale and shift they are the ones built, to within
    // half a step, and the file says a reader must know whole numbers)
    expect(json.extensionsRequired).toEqual(['KHR_mesh_quantization']);
    const node = json.nodes.find((n: { mesh?: number }) => n.mesh === 0), acc = json.accessors[json.meshes[0].primitives[0].attributes.POSITION], view = json.bufferViews[acc.bufferView];
    expect([acc.componentType, acc.normalized, view.byteStride]).toEqual([5122, true, 8]);
    const at = new DataView(bin.buffer, bin.byteOffset + view.byteOffset), built = rock.pieces[0].levels[0].positions;
    let worst = 0;
    for (let i = 0; i < acc.count; i++) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs((at.getInt16(i * 8 + k * 2, true) / 32767) * node.scale[0] + node.translation[k] - built[i * 3 + k]));
    expect(worst).toBeLessThanOrEqual((node.scale[0] / 32767) * 0.51);
    // (and plain floats on request: the very bytes built)
    const plain = readGLB((await exportGLB(rock, recipe, { floats: true })).glb), pAcc = plain.json.accessors[plain.json.meshes[0].primitives[0].attributes.POSITION], pView = plain.json.bufferViews[pAcc.bufferView];
    expect(plain.json.extensionsRequired).toBeUndefined();
    expect(Buffer.from(plain.bin.buffer.slice(plain.bin.byteOffset + pView.byteOffset, plain.bin.byteOffset + pView.byteOffset + pView.byteLength)).equals(Buffer.from(built.buffer, built.byteOffset, built.byteLength))).toBe(true);
    for (const v of json.bufferViews) expect(v.byteOffset % 4).toBe(0);
    expect(json.buffers[0].byteLength).toBe(bin.length);
  });
  it('writes one level alone, and the same bytes every time', async () => {
    const one = await exportGLB(rock, recipe, { levels: [3] });
    expect(readGLB(one.glb).json.meshes.length).toBe(1);
    expect(readGLB(one.glb).json.extensionsUsed).toEqual(['KHR_mesh_quantization']);
    expect(one.glb.length).toBeLessThan(60 * 1024);
    expect(Buffer.from((await exportGLB(rock, recipe)).glb).equals(Buffer.from((await exportGLB(rock, recipe)).glb))).toBe(true);
    await expect(exportGLB(build(recipe, { quality: 'preview' }), recipe)).rejects.toThrow(/full build/);
  });
  it('writes PNG pictures on request, and they read back exactly', async () => {
    const { glb } = await exportGLB(rock, recipe, { levels: [2], pictures: 'png' }), { json, bin } = readGLB(glb);
    const image = json.images[json.textures[json.materials[0].pbrMetallicRoughness.baseColorTexture.index].source], view = json.bufferViews[image.bufferView];
    expect(image.mimeType).toBe('image/png');
    const png = PNG.sync.read(Buffer.from(bin.subarray(view.byteOffset, view.byteOffset + view.byteLength))), maps = rock.pieces[0].levels[2].maps!;
    expect(png.width).toBe(maps.size);
    expect(Buffer.from(png.data).equals(Buffer.from(maps.colour))).toBe(true);
  });
});

describe('encodeJPEG', () => {
  it('writes the markers of a baseline JFIF file with the picture\'s size', () => {
    const w = 20, h = 12, data = new Uint8Array(w * h * 3);
    for (let i = 0; i < data.length; i++) data[i] = (i * 37) & 255;
    const j = encodeJPEG(data, w, h, 3, 80);
    expect([j[0], j[1], j[2], j[3]]).toEqual([0xff, 0xd8, 0xff, 0xe0]);
    expect(String.fromCharCode(j[6], j[7], j[8], j[9])).toBe('JFIF');
    let at = 2, sof: number[] | null = null, tables = 0, huffman = 0;
    while (at < j.length && j[at] === 0xff && j[at + 1] !== 0xda) {
      const len = (j[at + 2] << 8) | j[at + 3];
      if (j[at + 1] === 0xc0) sof = [...j.subarray(at + 4, at + 4 + len - 2)];
      if (j[at + 1] === 0xdb) tables++;
      if (j[at + 1] === 0xc4) {
        huffman++;
        // (as many symbols as the 16 length counts say, and no code of all ones: the counts fit a binary tree with room to spare)
        const counts = [...j.subarray(at + 5, at + 21)];
        expect(counts.reduce((a, b) => a + b, 0)).toBe(len - 2 - 17);
        let room = 1;
        for (const c of counts) { room = room * 2 - c; expect(room).toBeGreaterThan(0); }
      }
      at += 2 + len;
    }
    expect(j[at + 1]).toBe(0xda);
    expect(sof).toEqual([8, 0, h, 0, w, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
    expect(tables).toBe(2);
    expect(huffman).toBe(4);
    expect([j[j.length - 2], j[j.length - 1]]).toEqual([0xff, 0xd9]);
    // (no marker inside the picture's data: every FF there is followed by 00)
    for (let i = at + 14; i < j.length - 2; i++) if (j[i] === 0xff) expect(j[i + 1]).toBe(0);
  });
  it('is smaller at lower quality and the same bytes every time', () => {
    const m = rock.pieces[0].levels[1].maps!;
    const hi = encodeJPEG(m.colour, m.size, m.size, 4, 92), lo = encodeJPEG(m.colour, m.size, m.size, 4, 40);
    expect(lo.length).toBeLessThan(hi.length);
    expect(Buffer.from(encodeJPEG(m.colour, m.size, m.size, 4, 92)).equals(Buffer.from(hi))).toBe(true);
  });
  it('sits beside a PNG encoder that round-trips', async () => {
    const data = new Uint8Array(8 * 8 * 3).map((_, i) => (i * 11) & 255);
    expect(Buffer.from(PNG.sync.read(Buffer.from(await encodePNG(data, 8, 8, 3))).data.filter((_, i) => i % 4 !== 3)).equals(Buffer.from(data))).toBe(true);
  });
});

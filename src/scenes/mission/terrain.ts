// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Draws the tile map in baked chunks of CHUNK x CHUNK tiles. Mining marks
// the chunks around a changed tile dirty (a tile's look depends on its
// neighbours), and only those are baked again, a few per frame at most.

import { bake, release } from "../../engine/bake.ts";
import type { Camera } from "../../engine/camera.ts";
import { bakeTerrainAtlas, decorAt, GLOWING_DECOR, TerrainCell, TILE_PX } from "../../art/terrain.ts";
import { Tile, type TileMap } from "../../sim/tilemap.ts";

const CHUNK = 16;
const CHUNK_PX = CHUNK * TILE_PX;
const REBAKES_PER_FRAME = 4;

/** A stable variant per tile position, so rebaking never changes the look. */
function variant(x: number, y: number, count: number): number {
  return ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0) % count;
}

export class TerrainRenderer {
  private readonly map: TileMap;
  private readonly atlas: ImageBitmap;
  /** Per tile: 1 where the floor is flooded (the world's wet map). */
  private readonly wet: Uint8Array | undefined;
  private readonly cols: number;
  private readonly rows: number;
  private readonly chunks: (ImageBitmap | undefined)[];
  private readonly dirty: Uint8Array;
  private cursor = 0;

  /** Tiles kept free of clutter (such as the camp's). */
  private readonly clear: (x: number, y: number) => boolean;

  constructor(map: TileMap, clear: (x: number, y: number) => boolean = () => false, biome = 0, wet?: Uint8Array) {
    this.map = map;
    this.atlas = bakeTerrainAtlas(biome);
    this.wet = wet;
    this.glowingHazards = map.kind.some((k) => k === Tile.Spore || k === Tile.Ember);
    this.clear = clear;
    this.cols = Math.ceil(map.width / CHUNK);
    this.rows = Math.ceil(map.height / CHUNK);
    this.chunks = new Array<ImageBitmap | undefined>(this.cols * this.rows).fill(undefined);
    this.dirty = new Uint8Array(this.cols * this.rows).fill(1);
    this.cursor = map.changeCount;
  }

  /** Draws one atlas cell (e.g. cracks) over tile (tx, ty). */
  drawCell(ctx: CanvasRenderingContext2D, camera: Camera, cell: number, tx: number, ty: number): void {
    // Sized from rounded edges, so cells meet without gaps at any zoom.
    const sx = camera.screenX(tx * TILE_PX);
    const sy = camera.screenY(ty * TILE_PX);
    ctx.drawImage(this.atlas, cell * TILE_PX, 0, TILE_PX, TILE_PX, sx, sy, camera.screenX((tx + 1) * TILE_PX) - sx, camera.screenY((ty + 1) * TILE_PX) - sy);
  }

  /**
   * Calls `glow(tx, ty, kind)` for each glowing piece of clutter on open
   * ground in view (kind counts from the first glowing one).
   */
  glowsInView(camera: Camera, glow: (tx: number, ty: number, kind: number) => void): void {
    const { map } = this;
    const x0 = Math.max(0, Math.floor(camera.worldX(0) / TILE_PX));
    const y0 = Math.max(0, Math.floor(camera.worldY(0) / TILE_PX));
    const x1 = Math.min(map.width - 1, Math.floor(camera.worldX(camera.viewWidth) / TILE_PX));
    const y1 = Math.min(map.height - 1, Math.floor(camera.worldY(camera.viewHeight) / TILE_PX));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (map.kind[map.index(x, y)] !== Tile.Floor) continue;
        const decor = this.decor(x, y);
        if (decor >= GLOWING_DECOR) glow(x, y, decor - GLOWING_DECOR);
      }
    }
  }

  /** Whether the mine holds any glowing hazards at all (they are never added later). */
  private readonly glowingHazards: boolean;

  /**
   * Calls `glow(tx, ty, cell)` for each spore pocket and ember vein in view
   * that borders open ground, with the atlas cell of its glow.
   */
  hazardsInView(camera: Camera, glow: (tx: number, ty: number, cell: number) => void): void {
    if (!this.glowingHazards) return;
    const { map } = this;
    const x0 = Math.max(1, Math.floor(camera.worldX(0) / TILE_PX));
    const y0 = Math.max(1, Math.floor(camera.worldY(0) / TILE_PX));
    const x1 = Math.min(map.width - 2, Math.floor(camera.worldX(camera.viewWidth) / TILE_PX));
    const y1 = Math.min(map.height - 2, Math.floor(camera.worldY(camera.viewHeight) / TILE_PX));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const kind = map.kind[map.index(x, y)];
        if (kind !== Tile.Spore && kind !== Tile.Ember) continue;
        if (!map.isOpen(x - 1, y) && !map.isOpen(x + 1, y) && !map.isOpen(x, y - 1) && !map.isOpen(x, y + 1)) continue;
        glow(x, y, kind === Tile.Spore ? TerrainCell.SporeGlow : TerrainCell.EmberGlow);
      }
    }
  }

  /**
   * Draws rock tile (tx, ty) again from its baked chunk, over whatever was
   * drawn since: rock stands in front of things behind its foot. Returns
   * false (drawing nothing) for open ground or a chunk not baked yet.
   */
  redrawRock(ctx: CanvasRenderingContext2D, camera: Camera, tx: number, ty: number): boolean {
    const { map } = this;
    if (!map.inside(tx, ty) || map.isOpen(tx, ty)) return false;
    const cx = Math.floor(tx / CHUNK);
    const cy = Math.floor(ty / CHUNK);
    const chunk = this.chunks[cy * this.cols + cx];
    if (!chunk) return false;
    const sx = camera.screenX(tx * TILE_PX);
    const sy = camera.screenY(ty * TILE_PX);
    ctx.drawImage(chunk, (tx - cx * CHUNK) * TILE_PX, (ty - cy * CHUNK) * TILE_PX, TILE_PX, TILE_PX, sx, sy, camera.screenX((tx + 1) * TILE_PX) - sx, camera.screenY((ty + 1) * TILE_PX) - sy);
    return true;
  }

  /** Marks the chunks round tile (x, y) for rebaking (e.g. when it flooded). */
  touch(x: number, y: number, radius: number): void {
    for (let dy = -radius; dy <= radius; dy += Math.min(radius, CHUNK) || 1) {
      for (let dx = -radius; dx <= radius; dx += Math.min(radius, CHUNK) || 1) {
        const cx = Math.floor((x + dx) / CHUNK);
        const cy = Math.floor((y + dy) / CHUNK);
        if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) this.dirty[cy * this.cols + cx] = 1;
      }
    }
  }

  private decor(x: number, y: number): number {
    return this.clear(x, y) ? -1 : decorAt(x, y);
  }

  /** Marks chunks touched by map changes since the last call. */
  update(): void {
    const { map } = this;
    this.cursor = map.changesSince(this.cursor, (i) => {
      const x = i % map.width;
      const y = (i - x) / map.width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = Math.floor((x + dx) / CHUNK);
          const cy = Math.floor((y + dy) / CHUNK);
          if (cx >= 0 && cy >= 0 && cx < this.cols && cy < this.rows) this.dirty[cy * this.cols + cx] = 1;
        }
      }
    });
  }

  draw(ctx: CanvasRenderingContext2D, camera: Camera): number {
    const x0 = Math.max(0, Math.floor(camera.worldX(0) / CHUNK_PX));
    const y0 = Math.max(0, Math.floor(camera.worldY(0) / CHUNK_PX));
    const x1 = Math.min(this.cols - 1, Math.floor(camera.worldX(camera.viewWidth) / CHUNK_PX));
    const y1 = Math.min(this.rows - 1, Math.floor(camera.worldY(camera.viewHeight) / CHUNK_PX));
    let rebakes = 0;
    for (let cy = y0; cy <= y1; cy++) {
      for (let cx = x0; cx <= x1; cx++) {
        const c = cy * this.cols + cx;
        let chunk = this.chunks[c];
        if (this.dirty[c] && (chunk === undefined || rebakes < REBAKES_PER_FRAME)) {
          if (chunk) release(chunk);
          chunk = this.bakeChunk(cx, cy);
          this.chunks[c] = chunk;
          this.dirty[c] = 0;
          rebakes++;
        }
        if (!chunk) continue;
        // Sized from rounded edges, so chunks meet without seams at any zoom.
        const sx = camera.screenX(cx * CHUNK_PX);
        const sy = camera.screenY(cy * CHUNK_PX);
        ctx.drawImage(chunk, sx, sy, camera.screenX((cx + 1) * CHUNK_PX) - sx, camera.screenY((cy + 1) * CHUNK_PX) - sy);
      }
    }
    return rebakes;
  }

  private bakeChunk(cx: number, cy: number): ImageBitmap {
    const { map, atlas } = this;
    return bake(CHUNK_PX, CHUNK_PX, (ctx) => {
      const put = (cell: number, x: number, y: number): void =>
        ctx.drawImage(atlas, cell * TILE_PX, 0, TILE_PX, TILE_PX, x, y, TILE_PX, TILE_PX);
      for (let ty = 0; ty < CHUNK; ty++) {
        for (let tx = 0; tx < CHUNK; tx++) {
          const x = cx * CHUNK + tx;
          const y = cy * CHUNK + ty;
          if (!map.inside(x, y)) continue;
          const px = tx * TILE_PX;
          const py = ty * TILE_PX;
          const kind = map.kind[map.index(x, y)];
          const openLeft = map.isOpen(x - 1, y);
          const openRight = map.isOpen(x + 1, y);
          const openAbove = map.isOpen(x, y - 1);
          const openBelow = map.isOpen(x, y + 1);
          if (kind === Tile.Floor) {
            put(TerrainCell.Floor + variant(x, y, 6), px, py);
            const decor = this.decor(x, y);
            if (decor >= 0) put(TerrainCell.Decor + decor, px, py);
            if (this.wet?.[map.index(x, y)] === 1) put(TerrainCell.Wet, px, py);
            if (!openAbove) put(TerrainCell.FloorShadowTop, px, py);
            if (!openLeft) put(TerrainCell.FloorShadowLeft, px, py);
            if (!openRight) put(TerrainCell.FloorShadowRight, px, py);
          } else {
            const bedrock = kind === Tile.Bedrock;
            put(bedrock ? TerrainCell.Bedrock + variant(x, y, 2) : TerrainCell.Rock + variant(x, y, 6), px, py);
            const special = kind === Tile.Vault || kind === Tile.Heartstone;
            const ore = kind !== undefined && kind >= Tile.Coal && kind <= Tile.Gem ? kind - Tile.Coal : -1;
            const hazard = kind !== undefined && kind >= Tile.Spore && kind <= Tile.Rubble ? kind - Tile.Spore : -1;
            if (kind === Tile.Vault) put(TerrainCell.Vault, px, py);
            else if (kind === Tile.Nest) put(TerrainCell.Nest, px, py);
            else if (kind === Tile.Wall) put(TerrainCell.Wall, px, py);
            else if (kind === Tile.Heartstone) put(TerrainCell.Heartstone, px, py);
            else if (ore >= 0) put(TerrainCell.Ore + ore, px, py);
            else if (hazard >= 0) put(TerrainCell.Hazard + hazard, px, py);
            if (!openAbove && !openBelow && !openLeft && !openRight) put(TerrainCell.RockDeep, px, py);
            if (openAbove) put(TerrainCell.Rim, px, py);
            if (openLeft) put(TerrainCell.EdgeLeft, px, py);
            if (openRight) put(TerrainCell.EdgeRight, px, py);
            if (openAbove && openLeft) put(TerrainCell.CornerLeft, px, py);
            if (openAbove && openRight) put(TerrainCell.CornerRight, px, py);
            if (openBelow && !special) {
              put(bedrock ? TerrainCell.BedrockFace : TerrainCell.Face + variant(x, y, 3), px, py);
              if (kind === Tile.Wall) put(TerrainCell.WallFace, px, py);
              if (ore >= 0) put(TerrainCell.FaceOre + ore, px, py);
              if (hazard >= 0) put(TerrainCell.FaceHazard + hazard, px, py);
            }
          }
        }
      }
    });
  }
}

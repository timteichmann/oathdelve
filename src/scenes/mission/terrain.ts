// SPDX-FileCopyrightText: 2026 Tim Teichmann
// SPDX-License-Identifier: AGPL-3.0-only

// Draws the tile map in baked chunks of CHUNK x CHUNK tiles. Mining marks
// the chunks around a changed tile dirty (a tile's look depends on its
// neighbours), and only those are baked again, a few per frame at most.

import { bake, release } from "../../engine/bake.ts";
import type { Camera } from "../../engine/camera.ts";
import { bakeTerrainAtlas, TerrainCell, TILE_PX } from "../../art/terrain.ts";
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
  private readonly atlas = bakeTerrainAtlas();
  private readonly cols: number;
  private readonly rows: number;
  private readonly chunks: (ImageBitmap | undefined)[];
  private readonly dirty: Uint8Array;
  private cursor = 0;

  constructor(map: TileMap) {
    this.map = map;
    this.cols = Math.ceil(map.width / CHUNK);
    this.rows = Math.ceil(map.height / CHUNK);
    this.chunks = new Array<ImageBitmap | undefined>(this.cols * this.rows).fill(undefined);
    this.dirty = new Uint8Array(this.cols * this.rows).fill(1);
    this.cursor = map.changeCount;
  }

  /** Draws one atlas cell (e.g. cracks) over tile (tx, ty). */
  drawCell(ctx: CanvasRenderingContext2D, camera: Camera, cell: number, tx: number, ty: number): void {
    const size = TILE_PX * camera.zoom;
    ctx.drawImage(this.atlas, cell * TILE_PX, 0, TILE_PX, TILE_PX, camera.screenX(tx * TILE_PX), camera.screenY(ty * TILE_PX), size, size);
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
    const zoom = camera.zoom;
    const size = CHUNK_PX * zoom;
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
        if (chunk) ctx.drawImage(chunk, camera.screenX(cx * CHUNK_PX), camera.screenY(cy * CHUNK_PX), size, size);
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
          if (kind === Tile.Floor) {
            put(TerrainCell.Floor + variant(x, y, 4), px, py);
            if (!map.isOpen(x, y - 1)) put(TerrainCell.FloorShadowTop, px, py);
            if (!openLeft) put(TerrainCell.FloorShadowLeft, px, py);
            if (!openRight) put(TerrainCell.FloorShadowRight, px, py);
          } else {
            const bedrock = kind === Tile.Bedrock;
            put(bedrock ? TerrainCell.Bedrock + variant(x, y, 2) : TerrainCell.Rock + variant(x, y, 4), px, py);
            if (kind === Tile.Vault) put(TerrainCell.Vault, px, py);
            else if (kind !== undefined && kind >= Tile.Coal) put(TerrainCell.Ore + kind - Tile.Coal, px, py);
            if (map.isOpen(x, y - 1)) put(TerrainCell.Rim, px, py);
            if (openLeft) put(TerrainCell.EdgeLeft, px, py);
            if (openRight) put(TerrainCell.EdgeRight, px, py);
            if (map.isOpen(x, y + 1)) put(bedrock ? TerrainCell.BedrockFace : TerrainCell.Face, px, py);
          }
        }
      }
    });
  }
}

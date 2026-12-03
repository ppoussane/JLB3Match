import { useState } from 'react';
import { BEARDS, EYES, HAIR_COLORS, HAIR_STYLES, MOUTHS, POSITIONS, SKIN_TONES } from '@game/content/types';
import type { Kit, PlayerDef, PlayerFace, Position } from '@game/content/types';
import { PIECES } from '@game/data/pieces';
import { api } from '../api';
import { Tile } from '../components/art';
import { Button, ColorInput, Field, ImageField, Modal, NumberInput, toast, toastError } from '../components/ui';

const POSITION_NAMES: Record<Position, string> = { GK: 'Goalkeeper', DF: 'Defender', MF: 'Midfielder', FW: 'Forward' };

const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];

export function randomFace(): PlayerFace {
  const hair = pick(HAIR_STYLES);
  return {
    skin: pick(SKIN_TONES),
    hair,
    hairColor: pick(HAIR_COLORS),
    beard: Math.random() < 0.55 ? 'none' : pick(BEARDS),
    mouth: pick(MOUTHS),
    eyes: Math.random() < 0.2 ? 'happy' : 'open',
    headband: hair === 'long' || Math.random() < 0.1,
    brow: Math.round((Math.random() * 2 - 1) * 20) / 20,
  };
}

const label = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function PlayerForm({ teamId, kit, player, onSaved, onClose }: { teamId: number; kit: Kit; player: PlayerDef | null; onSaved: (p: PlayerDef) => void; onClose: () => void }) {
  const [name, setName] = useState(player?.name ?? '');
  const [number, setNumber] = useState(player?.number ?? 10);
  const [position, setPosition] = useState<Position>(player?.position ?? 'MF');
  const [face, setFace] = useState<PlayerFace>(player?.face ?? randomFace);
  const [photo, setPhoto] = useState<string | null>(player?.photo ?? null);
  const [busy, setBusy] = useState(false);
  const setF = (patch: Partial<PlayerFace>): void => setFace((f) => ({ ...f, ...patch }));

  const save = async (): Promise<void> => {
    setBusy(true);
    try {
      const body = { name, number, position, face, photo };
      const r = player ? await api.put<{ player: PlayerDef }>(`/players/${player.id}`, body) : await api.post<{ player: PlayerDef }>(`/teams/${teamId}/players`, body);
      onSaved(r.player);
      toast(player ? 'Player saved' : 'Player added');
      onClose();
    } catch (e) {
      toastError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={player ? `Edit ${player.name}` : 'New player'} onClose={onClose} wide>
      <div className="tile-previews" aria-label="How the player looks on each tile type">
        {PIECES.map((p) => (
          <Tile key={p.name} piece={p} face={face} kit={kit} photo={photo} size={76} />
        ))}
      </div>
      <form
        className="player-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="row-3">
          <Field label="Name">
            <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} required autoFocus />
          </Field>
          <Field label="Shirt number">
            <NumberInput value={number} min={0} max={99} onChange={(n) => setNumber(Math.round(n))} />
          </Field>
          <Field label="Position">
            <select value={position} onChange={(e) => setPosition(e.target.value as Position)}>
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {POSITION_NAMES[p]}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <fieldset className="fieldset">
          <legend>Face</legend>
          <div className="row-2">
            <Field label="Skin">
              <ColorInput value={face.skin} onChange={(skin) => setF({ skin })} swatches={SKIN_TONES} />
            </Field>
            <Field label="Hair colour">
              <ColorInput value={face.hairColor} onChange={(hairColor) => setF({ hairColor })} swatches={HAIR_COLORS} />
            </Field>
          </div>
          <div className="row-4">
            <Field label="Hair">
              <select value={face.hair} onChange={(e) => setF({ hair: e.target.value as PlayerFace['hair'] })}>
                {HAIR_STYLES.map((h) => (
                  <option key={h} value={h}>
                    {label(h)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Beard">
              <select value={face.beard} onChange={(e) => setF({ beard: e.target.value as PlayerFace['beard'] })}>
                {BEARDS.map((b) => (
                  <option key={b} value={b}>
                    {label(b)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Mouth">
              <select value={face.mouth} onChange={(e) => setF({ mouth: e.target.value as PlayerFace['mouth'] })}>
                {MOUTHS.map((m) => (
                  <option key={m} value={m}>
                    {label(m)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Eyes">
              <select value={face.eyes} onChange={(e) => setF({ eyes: e.target.value as PlayerFace['eyes'] })}>
                {EYES.map((x) => (
                  <option key={x} value={x}>
                    {label(x)}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="row-2 align-end">
            <Field label={`Eyebrows: ${face.brow < -0.2 ? 'worried' : face.brow > 0.2 ? 'fierce' : 'relaxed'} (${face.brow.toFixed(2)})`}>
              <input type="range" min={-1} max={1} step={0.05} value={face.brow} onChange={(e) => setF({ brow: Number(e.target.value) })} />
            </Field>
            <label className="checkbox">
              <input type="checkbox" checked={face.headband} onChange={(e) => setF({ headband: e.target.checked })} />
              Headband
            </label>
          </div>
          <Button small kind="ghost" onClick={() => setFace(randomFace())}>
            Random face
          </Button>
        </fieldset>
        <Field label="Picture" hint="Best is a PNG with a transparent background: the tile's colour shows behind the player, and the tiles zoom in on the head. A photo with its own background also works (face near the top middle), but it covers the colour.">
          <ImageField value={photo} onChange={setPhoto} label="picture" square />
        </Field>
        <div className="modal-actions">
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" type="submit" busy={busy} disabled={!name.trim()}>
            {player ? 'Save player' : 'Add player'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

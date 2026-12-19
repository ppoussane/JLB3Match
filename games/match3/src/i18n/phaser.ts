import Phaser from 'phaser';
import { hasRtl, isFa } from '.';

/** Phaser measures a font's height with this text: Persian letters reach higher (آ، گ) and lower (ی، چ) than Latin ones. */
const MEASURE = '|MÉqgyآگچیژ';

type Style = {
  parent?: Phaser.GameObjects.Text;
  syncStyle(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D): void;
  setStyle(style?: Phaser.Types.GameObjects.Text.TextStyle, updateText?: boolean, setDefaults?: boolean): unknown;
};

/**
 * Persian text in Phaser. A line drawn left to right puts Persian punctuation at the wrong end, so a text with
 * Persian letters is drawn with the canvas set right to left. (Phaser's own `rtl` style also right-aligns every
 * line and moves the text's origin, so it isn't used: the canvas direction is set each time Phaser draws, and
 * Phaser places and aligns the lines as it does for any text.) Texts also measure their height with Persian
 * letters, so tall and deep letters aren't cut off.
 */
export function setUpPersianText(): void {
  if (!isFa) return;
  const proto = Phaser.GameObjects.TextStyle.prototype as unknown as Style;
  const sync = proto.syncStyle;
  proto.syncStyle = function (this: Style, canvas, context) {
    sync.call(this, canvas, context);
    context.textAlign = 'left';
    context.direction = hasRtl(this.parent?.text ?? '') ? 'rtl' : 'ltr';
  };
  const setStyle = proto.setStyle;
  proto.setStyle = function (this: Style, style, updateText, setDefaults) {
    return setStyle.call(this, style && !style.testString ? { ...style, testString: MEASURE } : style, updateText, setDefaults);
  };
}

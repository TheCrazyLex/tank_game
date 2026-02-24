export class SceneManager {
  constructor() {
    this.scenes = new Map();
    this.current = null;
    this.currentName = null;
  }

  add(name, scene) {
    this.scenes.set(name, scene);
    return this;
  }

  go(name, data) {
    const next = this.scenes.get(name);
    if (!next) throw new Error(`Scene not found: ${name}`);
    if (this.current && this.current.exit) {
      this.current.exit();
    }
    this.current = next;
    this.currentName = name;
    if (next.enter) next.enter(data);
  }

  update(dt) {
    if (this.current && this.current.update) this.current.update(dt);
  }

  render() {
    if (this.current && this.current.render) this.current.render();
  }
}

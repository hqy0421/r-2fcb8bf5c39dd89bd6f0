import { inputLabel, node, request, selectLabel } from './forms.js';
import { downloads, notebookHistory, plotStatus, quality, readingsTable } from './notebook-view.js';

function button(label, className, type = 'button') {
  const result = node('button', label, className);
  result.type = type;
  return result;
}

function labelGroup(label, values, value) {
  return selectLabel(label, value, Object.entries(values).map(([key, name]) => [key, name]));
}

export class FieldNotebook {
  constructor(host) {
    this.host = host;
    this.report = null;
    this.id = null;
    this.editing = null;
    this.highlight = null;
    this.filter = { plot: '', quality: '' };
    this.inFlight = false;
    this.person = '';
    this.banner = node('p', undefined, 'notice');
    this.banner.setAttribute('role', 'status');
    this.summary = node('div');
    this.input = node('div');
    this.results = node('div');
    this.revisions = node('div');
    host.append(this.banner, this.summary, this.input, this.results, this.revisions);
  }

  path() {
    return '/api/sessions/' + encodeURIComponent(this.id) + '/observations';
  }

  async load(id) {
    if (this.inFlight) return;
    if (this.id !== id) {
      this.id = id;
      this.editing = null;
      this.highlight = null;
      this.filter = { plot: '', quality: '' };
    }
    this.inFlight = true;
    this.banner.textContent = '';
    try {
      this.report = await request(this.path());
      this.render();
    } catch (error) {
      this.banner.textContent = error.message;
    } finally {
      this.inFlight = false;
    }
  }

  render() {
    this.summary.replaceChildren(plotStatus(this.report));
    this.paintForm();
    this.paintResults();
    this.paintHistory();
  }

  paintForm() {
    const report = this.report;
    if (!report.eligible.length) {
      this.input.replaceChildren(node('p', '现场确认至少完成一个样地后可登记观察。'));
      return;
    }
    const prior = this.editing;
    const form = node('form', undefined, 'observation-form');
    const [plotLabel, site] = selectLabel('样地', prior?.plot ?? report.eligible[0].id,
      report.eligible.map(item => [item.id, item.label]));
    const [kindLabel, kind] = selectLabel('项目', prior?.kind ?? Object.keys(report.protocols)[0],
      Object.entries(report.protocols).map(([key, info]) => [key, info.name + '（' + info.unit + '）']));
    const [tagLabel, tag] = inputLabel('分样编号', prior?.tag, { type: 'text', maxLength: 24, required: true });
    const [qualityLabel, qualityInput] = labelGroup('读数情况', quality, prior?.quality ?? 'direct');
    const [readingLabel, value] = inputLabel('数值', prior?.value, { type: 'number' });
    const [personLabel, observer] = inputLabel('记录人', this.person, { type: 'text', maxLength: 36, required: true });
    const [noteLabel, note] = inputLabel(prior ? '修正原因' : '备注', '',
      { type: 'text', maxLength: 160 });
    if (prior) {
      site.disabled = true;
      kind.disabled = true;
      tag.readOnly = true;
    }
    const inputNodes = { plot: site, kind, tag, quality: qualityInput, value, observer, note };
    for (const [name, input] of Object.entries(inputNodes)) input.name = name;
    const units = node('span', undefined, 'field-note');
    readingLabel.append(units);
    const adjust = () => {
      const settings = report.protocols[kind.value];
      value.disabled = qualityInput.value === 'unusable';
      value.required = !value.disabled;
      if (value.disabled) value.value = '';
      value.min = settings.min;
      value.max = settings.max;
      value.step = settings.whole ? '1' : 'any';
      units.textContent = value.disabled ? '记为缺测' : settings.unit;
      note.required = Boolean(prior) || qualityInput.value !== 'direct';
    };
    kind.addEventListener('change', adjust);
    qualityInput.addEventListener('change', adjust);
    const fields = node('div', undefined, 'observation-fields');
    fields.append(plotLabel, kindLabel, tagLabel, qualityLabel, readingLabel, personLabel, noteLabel);
    const controls = node('div', undefined, 'buttons');
    const save = button(prior ? '保存修正' : '登记观察', undefined, 'submit');
    controls.append(save);
    if (prior) {
      const cancel = button('取消修正', 'secondary');
      cancel.addEventListener('click', () => {
        this.editing = null;
        this.paintForm();
      });
      controls.append(cancel);
    }
    form.append(fields, controls);
    form.addEventListener('submit', event => {
      event.preventDefault();
      this.write({
        id: prior?.id,
        plot: site.value, kind: kind.value, tag: tag.value, quality: qualityInput.value,
        value: value.disabled ? null : value.valueAsNumber, observer: observer.value, note: note.value,
        version: report.version,
      }, save, inputNodes);
    });
    adjust();
    this.input.replaceChildren(node('h3', prior ? '修正 ' + prior.tag : '登记现场观察'), form);
  }

  async write(payload, save, inputNodes) {
    if (this.inFlight) return;
    this.inFlight = true;
    save.disabled = true;
    try {
      this.report = await request(this.path(), payload);
      this.person = payload.observer;
      this.editing = null;
      this.banner.textContent = '已登记 ' + payload.tag + '。';
      this.render();
    } catch (error) {
      this.banner.textContent = error.message;
      if (error.status === 409 && error.field === 'version') {
        try {
          this.report = await request(this.path());
          this.editing = null;
          this.render();
        } catch (refreshError) {
          this.banner.textContent += ' ' + refreshError.message;
        }
      } else {
        inputNodes[error.field]?.focus();
      }
    } finally {
      this.inFlight = false;
      save.disabled = false;
    }
  }

  begin(row) {
    this.editing = row;
    this.paintForm();
    this.input.querySelector('[name="value"]')?.focus();
  }

  paintHistory() {
    const found = notebookHistory(this.report, this.highlight);
    this.revisions.replaceChildren(...(found ? [found] : []));
  }

  paintResults() {
    if (!this.report.readings.length) {
      this.results.replaceChildren(node('p', '还没有观察记录。'));
      return;
    }
    const filters = node('div', undefined, 'observation-filters');
    const [plotLabel, plot] = selectLabel('查看样地', this.filter.plot,
      [['', '所有样地'], ...this.report.status.map(item => [item.plot, item.label])]);
    const [qualityLabel, qualityFilter] = selectLabel('筛选情况', this.filter.quality,
      [['', '所有情况'], ...Object.entries(quality)]);
    filters.append(plotLabel, qualityLabel);
    const display = node('div');
    const update = () => {
      this.filter = { plot: plot.value, quality: qualityFilter.value };
      const rows = this.report.readings.filter(row =>
        (!plot.value || plot.value === row.plot) && (!qualityFilter.value || qualityFilter.value === row.quality));
      display.replaceChildren(rows.length ? readingsTable(this.report, rows, key => {
        this.highlight = key;
        this.paintHistory();
        this.revisions.scrollIntoView({ block: 'nearest' });
      }, row => this.begin(row)) : node('p', '未找到符合条件的观察。'));
    };
    plot.addEventListener('change', update);
    qualityFilter.addEventListener('change', update);
    update();
    this.results.replaceChildren(node('h3', '已登记观察'), filters, display, downloads(this.report));
  }
}

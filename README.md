# CoreRibbon

[Open CoreRibbon](https://loaff123.github.io/coreribbon/) · [简体中文](#简体中文)

A 0.6 m layer crosses the first 100 m of the example borehole twice. A straight line between the two survey stations misses both intervals. CoreRibbon clips the continuous minimum-curvature trajectory against both faces of a plane-parallel layer. It reports **length along the hole** and shows which depths remain inside when the entire layer moves.

## Try it

Run `node cli.mjs demo` with Node 24. No packages or network access are needed. To explore the section, run `python3 -m http.server 3000 --bind 127.0.0.1` here and visit [the local viewer](http://127.0.0.1:3000/).

1. Compare the dashed station chords with the curved trace. The vertical axis is distance along the layer normal. Use **Full range** to see the rest of the hole.
2. Select an interval number to inspect its midpoint or use the arrow keys on the depth slider. Move the layer toward +0.217 m using the event menu and watch the first two intervals join.
3. Use **Edit survey** to paste comma-separated station rows without a header. Download the input before refreshing. Calculations stay in the browser. Downloads always use the unshifted job, even during a shift preview.

```text
arc 21.590 m 30.245–39.823, 60.177–69.755, 202.725–205.159
possible 64.538 m 22.199–77.801, 199.367–208.304
certain 0.000 m none
Mean over uniform shift 21.170 m
```

**Possible** is the union over shifts and **certain** the intersection. Each refers to individual depths. The union length can exceed every single realisation. The mean assumes one common shift uniformly distributed over the allowed range.

## Use a survey

```sh
node cli.mjs plan examples/usgs142a.json > ../report.json
node cli.mjs verify examples/usgs142a.json ../report.json
node cli.mjs csv examples/usgs142a.json > ../intervals.csv
```

This example uses five published survey angles from USGS 142A. The first station at 100 ft is the local origin. A **hypothetical** layer intersects the model from 49.905 to 72.700 m along this segment. See [data provenance and the endpoint comparison](REPORT.md#survey-example).

```json
{"survey":[[0,78,90],[100,102,90],[160,84,90],[245,70,135],[320,80,165]],"dip":0,"azimuth":0,"offset":4.7,"thickness":0.6,"uncertainty":0.8}
```

- Each row is measured depth (MD) in metres, inclination from down in degrees (0–180), and azimuth clockwise from north (0 inclusive to 360 exclusive). Use 2–501 stations starting at zero, increasing by at least 0.01 m up to 10,000 m. Adjacent directions may differ by at most 150°.
- Dip 0–90° goes down toward the given azimuth. Offset is signed midplane distance from the first station along the [normal](REPORT.md#model), within ±20,000 m. True thickness and maximum absolute shift are 0.001–10,000 m. A zero shift range is also valid.
- CLI files must be regular UTF-8 files up to 1 MiB. Use exactly these six keys, once each. Use plain decimals with at most six fractional digits, no trailing fractional zeros, escapes, negative zero or exponent notation.
- The CSV contains nominal, possible and certain components with eight decimals. An absent band has no rows. A touch is a zero-length closed interval. JSON includes the input, stations, bands, uniform mean and candidate event shifts. `verify` requires byte-for-byte regeneration including field order and final LF. Use the same Node runtime. Other engines can differ in the last digits.

## Reproduce

```sh
node --test test.mjs
python3 -I -B reference.py
node benchmark.mjs > ../benchmark.json
python3 -I -B release.py ../source.zip
python3 -I -B release.py --site ../site.zip
```

For browser checks use Chromium on PATH, Python 3.12 and npm. The following installs locked QA dependencies. Output paths should be new.

```sh
python3 -m venv ../env
../env/bin/python -m pip install -r requirements.txt
npm ci --prefix qa --ignore-scripts
../env/bin/python -I -B browser.py ../shots
../env/bin/python -I -B a11y.py
```

This is a geometry review and teaching tool. The actual trajectory between stations is unknown. Near-parallel and grazing contacts can be very sensitive. The model excludes survey errors, faults and changes in thickness or dip. See [methods, tests, limitations and licences](REPORT.md). Code under [MIT](LICENSE).

## 简体中文

示例孔前 100 米两次穿过真厚度 0.6 米的薄层。直接连接两端测站会漏掉这两段。CoreRibbon 按最小曲率模型重建连续孔迹，计算孔迹在两平行层面之间的**沿孔长度**，并标出整层平移时仍在层内的测深范围。

用 Node 24 运行 `node cli.mjs demo`，无需联网或安装依赖。运行 `python3 -m http.server 3000 --bind 127.0.0.1` 后打开[本地页面](http://127.0.0.1:3000/)，切换简体中文。点表格序号查看交段中点，也可用方向键调节测深。在临界位置菜单选择约 +0.217 米，观察前两段如何连成一段。图的纵轴沿地层法向。编辑测站时每行填三个逗号分隔的数，不含表头。刷新会清空修改，下载始终以未平移的输入为准。

示例名义交长 21.590 米。允许沿法向平移 ±0.8 米时，可能交段是各位置交段的并集，长 64.538 米，必然交段是交集，本例为空。并集可能比任一单独位置的交段都长。假设两界面共同均匀平移，平均交长为 21.170 米。

上方 JSON 中每行依次为测深（米）、相对竖直向下的井斜角、从北顺时针量的方位角。2–501 站，首站为零，间距至少 0.01 米，总长至多 10 千米，相邻方向夹角至多 150°。地层参数依次为倾角、倾向方位角、中面有符号法距、真厚度和最大平移量。角度用度，距离用米，最多六位小数，去除小数末尾的零。仅接触的点保留为零长度交段。

运行 `node cli.mjs plan examples/usgs142a.json` 可复算 USGS 142A 的五个公开测站。以 100 英尺处为局部原点，**假设**薄层的模型交段为 49.905–72.700 米。真实孔迹及地层交点未经现场验证。近切或近乎平行时结果对输入和舍入敏感，未考虑测量误差和地层形变。测试、导出及打包命令见上文，[技术报告](REPORT.md)含独立核算、反例和来源。代码采用 MIT 许可。

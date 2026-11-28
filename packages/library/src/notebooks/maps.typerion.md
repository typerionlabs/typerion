---
typerion: 1
title: "Maps"
summary: "Compare mapped population estimates and combine picks from three maps in one SQL table."
---

<!-- cell intro -->
Draw population maps in TypeScript, Python and R, then combine their picks in SQL.
These examples assume you can draw a chart and use a pick, as covered in [Charts](/examples/charts).
Click a country or territory on the first map to add its population estimate to the table below the maps.

The examples use Vega-Lite in TypeScript, Altair in Python and ggplot2 in R.
Each passes a library's chart to `chart` and uses the same population rows and geographic shapes.

<!-- cell spatial -->
## Geographic data

The `countries` data cell holds names, continents and population estimates from Natural Earth
[@naturalEarth]. Its rows match the countries and territories in the 1:110 million shapes used here.
The `country` field names both countries and territories.
Coverage follows the shape file, so places absent from that file are absent from these maps.

These are stored estimates, not a live population feed.
The table does not record their reference year, so do not treat them as current counts.
Color represents total population, not population per unit of area.

```csv {#countries key=country set=continent read=""}
country,continent,population
Afghanistan,Asia,38041754
Albania,Europe,2854191
Algeria,Africa,43053054
Angola,Africa,31825295
Antarctica,Antarctica,4490
Argentina,South America,44938712
Armenia,Asia,2957731
Australia,Oceania,25364307
Austria,Europe,8877067
Azerbaijan,Asia,10023318
Bahamas,North America,389482
Bangladesh,Asia,163046161
Belarus,Europe,9466856
Belgium,Europe,11484055
Belize,North America,390353
Benin,Africa,11801151
Bhutan,Asia,763092
Bolivia,South America,11513100
Bosnia and Herz.,Europe,3301000
Botswana,Africa,2303697
Brazil,South America,211049527
Brunei,Asia,433285
Bulgaria,Europe,6975761
Burkina Faso,Africa,20321378
Burundi,Africa,11530580
Cambodia,Asia,16486542
Cameroon,Africa,25876380
Canada,North America,37589262
Central African Rep.,Africa,4745185
Chad,Africa,15946876
Chile,South America,18952038
China,Asia,1397715000
Colombia,South America,50339443
Congo,Africa,5380508
Costa Rica,North America,5047561
Croatia,Europe,4067500
Cuba,North America,11333483
Cyprus,Asia,1198575
Czechia,Europe,10669709
Côte d'Ivoire,Africa,25716544
Dem. Rep. Congo,Africa,86790567
Denmark,Europe,5818553
Djibouti,Africa,973560
Dominican Rep.,North America,10738958
Ecuador,South America,17373662
Egypt,Africa,100388073
El Salvador,North America,6453553
Eq. Guinea,Africa,1355986
Eritrea,Africa,6081196
Estonia,Europe,1326590
Ethiopia,Africa,112078730
Falkland Is.,South America,3398
Fiji,Oceania,889953
Finland,Europe,5520314
Fr. S. Antarctic Lands,Seven seas (open ocean),140
France,Europe,67059887
Gabon,Africa,2172579
Gambia,Africa,2347706
Georgia,Asia,3720382
Germany,Europe,83132799
Ghana,Africa,30417856
Greece,Europe,10716322
Greenland,North America,56225
Guatemala,North America,16604026
Guinea,Africa,12771246
Guinea-Bissau,Africa,1920922
Guyana,South America,782766
Haiti,North America,11263077
Honduras,North America,9746117
Hungary,Europe,9769949
Iceland,Europe,361313
India,Asia,1366417754
Indonesia,Asia,270625568
Iran,Asia,82913906
Iraq,Asia,39309783
Ireland,Europe,4941444
Israel,Asia,9053300
Italy,Europe,60297396
Jamaica,North America,2948279
Japan,Asia,126264931
Jordan,Asia,10101694
Kazakhstan,Asia,18513930
Kenya,Africa,52573973
Kosovo,Europe,1794248
Kuwait,Asia,4207083
Kyrgyzstan,Asia,6456900
Laos,Asia,7169455
Latvia,Europe,1912789
Lebanon,Asia,6855713
Lesotho,Africa,2125268
Liberia,Africa,4937374
Libya,Africa,6777452
Lithuania,Europe,2786844
Luxembourg,Europe,619896
Madagascar,Africa,26969307
Malawi,Africa,18628747
Malaysia,Asia,31949777
Mali,Africa,19658031
Mauritania,Africa,4525696
Mexico,North America,127575529
Moldova,Europe,2657637
Mongolia,Asia,3225167
Montenegro,Europe,622137
Morocco,Africa,36471769
Mozambique,Africa,30366036
Myanmar,Asia,54045420
N. Cyprus,Asia,326000
Namibia,Africa,2494530
Nepal,Asia,28608710
Netherlands,Europe,17332850
New Caledonia,Oceania,287800
New Zealand,Oceania,4917000
Nicaragua,North America,6545502
Niger,Africa,23310715
Nigeria,Africa,200963599
North Korea,Asia,25666161
North Macedonia,Europe,2083459
Norway,Europe,5347896
Oman,Asia,4974986
Pakistan,Asia,216565318
Palestine,Asia,4685306
Panama,North America,4246439
Papua New Guinea,Oceania,8776109
Paraguay,South America,7044636
Peru,South America,32510453
Philippines,Asia,108116615
Poland,Europe,37970874
Portugal,Europe,10269417
Puerto Rico,North America,3193694
Qatar,Asia,2832067
Romania,Europe,19356544
Russia,Europe,144373535
Rwanda,Africa,12626950
S. Sudan,Africa,11062113
Saudi Arabia,Asia,34268528
Senegal,Africa,16296364
Serbia,Europe,6944975
Sierra Leone,Africa,7813215
Slovakia,Europe,5454073
Slovenia,Europe,2087946
Solomon Is.,Oceania,669823
Somalia,Africa,10192317
Somaliland,Africa,5096159
South Africa,Africa,58558270
South Korea,Asia,51709098
Spain,Europe,47076781
Sri Lanka,Asia,21803000
Sudan,Africa,42813238
Suriname,South America,581363
Sweden,Europe,10285453
Switzerland,Europe,8574832
Syria,Asia,17070135
Taiwan,Asia,23568378
Tajikistan,Asia,9321018
Tanzania,Africa,58005463
Thailand,Asia,69625582
Timor-Leste,Asia,1293119
Togo,Africa,8082366
Trinidad and Tobago,North America,1394973
Tunisia,Africa,11694719
Turkey,Asia,83429615
Turkmenistan,Asia,5942089
Uganda,Africa,44269594
Ukraine,Europe,44385155
United Arab Emirates,Asia,9770529
United Kingdom,Europe,66834405
United States of America,North America,328239523
Uruguay,South America,3461734
Uzbekistan,Asia,33580650
Vanuatu,Oceania,299882
Venezuela,South America,28515829
Vietnam,Asia,96462106
W. Sahara,Africa,603253
Yemen,Asia,29161922
Zambia,Africa,17861030
Zimbabwe,Africa,14645468
eSwatini,Africa,1148130
```

<!-- cell maps -->
## Map population estimates

The shapes come from `/data/countries-110m.json`, a TopoJSON file served with the notebook.
Vega-Lite and Altair match `country` to the shapes' `properties.name`.
R reads the shapes with `sf`, splits them at the dateline and joins them to the population rows.
When adapting these examples, match the names on both sides of the join.

All three maps use an Equal Earth projection, which preserves relative areas.
The logarithmic population scale makes equal color steps represent ratios, not equal numbers of people.
Large land area does not imply large population.
Use **Show data** to inspect names and estimates. Vega-Lite and Altair also show them on hover.

## Combine map picks

With a `points` pick, click or tap countries and territories to add them, then click them again to remove them.
The SQL query below the maps combines all three picks with `union` and sorts the rows by population.
With nothing picked on any map, the query returns no rows.
Pick the same place on two maps to see it listed only once.

```ts {#world-vega read="code output"}
import {chart} from 'typerion:view';
import {rows} from 'cell:countries';

export const vegaCountries = chart({
  $schema: 'https://vega.github.io/schema/vega-lite/v6.json',
  description: "Population estimates for mapped countries and territories, from Natural Earth, drawn with Vega-Lite",
  width: 560,
  height: 280,
  data: {values: rows},
  transform: [
    {
      lookup: 'country',
      from: {data: {url: '/data/countries-110m.json', format: {type: 'topojson', feature: 'countries'}}, key: 'properties.name'},
      as: 'shape'
    }
  ],
  // Use a fixed world extent because shapes crossing the dateline can distort an automatic fit.
  projection: {type: 'equalEarth', scale: 103, translate: [280, 140]},
  mark: 'geoshape',
  encoding: {
    shape: {field: 'shape', type: 'geojson'},
    color: {field: 'population', type: 'quantitative', scale: {type: 'log'}, title: 'Population'},
    tooltip: [
      {field: 'country', title: 'Country'},
      {field: 'population', title: 'Population', format: ','}
    ]
  }
}, {pick: 'points', label: 'Countries, Vega-Lite'});
```

```python {#world-altair read="code output"}
import altair as alt
from typerion.view import chart
from cell.countries import rows

shapes = alt.UrlData('/data/countries-110m.json', format=alt.DataFormat(type='topojson', feature='countries'))
altair_countries = chart(alt.Chart(alt.Data(values=rows)).transform_lookup(
    lookup='country', from_=alt.LookupData(shapes, key='properties.name'), as_='shape',
).mark_geoshape().encode(
    shape=alt.Shape('shape:G'),
    color=alt.Color('population:Q', scale=alt.Scale(type='log'), title='Population'),
    tooltip=[alt.Tooltip('country:N', title='Country'), alt.Tooltip('population:Q', title='Population', format=',')],
).project(type='equalEarth', scale=103, translate=[280, 140]).properties(
    description="Population estimates for mapped countries and territories, from Natural Earth, drawn with Altair", width=560, height=280,
), pick='points', label='Countries, Altair')

__all__ = ['altair_countries']
```

```r {#world-ggplot shares="ggplot_countries:import('typerion:view').PointsPick<{country:string;continent:string;population:number}>" read="code output"}
library(ggplot2)

# Read longitude and latitude explicitly, then split shapes at the dateline to avoid lines across the map.
shapes <- sf::st_read("/data/countries-110m.json", layer = "countries", crs = 4326, quiet = TRUE)
shapes <- suppressWarnings(sf::st_wrap_dateline(shapes))
world <- merge(shapes[, "name"], cell.countries::rows, by.x = "name", by.y = "country")
names(world)[names(world) == "name"] <- "country"
#' @export
ggplot_countries <- typerion::chart(
  ggplot(world) + geom_sf(aes(fill = population), linewidth = 0.1) +
    scale_fill_continuous(trans = "log10", labels = scales::label_comma()) +
    coord_sf(crs = "+proj=eqearth") + labs(fill = "Population") + theme_void(),
  alt = "Population estimates for mapped countries and territories, from Natural Earth, drawn with ggplot2", pick = "points",
  label = "Countries, ggplot2", width = 7, height = 3.4
)
```

```sql {#picked-countries columns="country:text continent:text population:number" read="code output"}
-- `union` removes duplicate rows when a place is picked on more than one map.
select country, continent, population from cell.world_vega.vegaCountries
union select country, continent, population from cell.world_altair.altair_countries
union select country, continent, population from cell.world_ggplot.ggplot_countries
order by population desc
```

```bibtex {.references}
@misc{naturalEarth,
  author = {{Natural Earth}},
  title = {Admin 0 – Countries, 1:110m},
  year = {2026},
  url = {https://www.naturalearthdata.com/downloads/110m-cultural-vectors/},
  license = {Public domain}
}
```

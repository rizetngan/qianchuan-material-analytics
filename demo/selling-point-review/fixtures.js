/* Synthetic, reproducible demo creatives. No client data or real account identifiers. */
window.REVIEW_FIXTURES = (() => {
  const products = {
    cup: {
      name: '通勤随行杯', prefix: 'QC', poster: 'cup-hero',
      points: [
        ['防漏',26,8400,294,7056], ['外观',4,500,22,704],
        ['保温',32,12000,360,10080], ['便携',23,6000,156,3276],
        ['单手开盖',18,4800,108,2700], ['容量',11,3200,64,1728],
        ['易清洗',9,2400,42,1218], ['耐用',7,1800,28,840],
      ],
      scripts: {
        防漏: ['开场展示杯盖闭合，再对照倒置的状态。','这里拍近一点，观察密封圈和杯口。','倒过来放，包里也不会漏。','通勤路上和差旅都能随手带上。'],
        外观: ['先把杯子放到自然光下。','从这个角度看，颜色会更接近实物。','杯身是偏暖的雾面色。','日常放在桌面上也很协调。'],
        保温: ['出门前先倒入热饮。','给温度计一个近景。','到工位以后，再打开对比。','真实温度还要结合时间与环境看。'],
        便携: ['先展示包里的日常物件。','这个位置刚好可以把杯子放进去。','走路时，包侧不容易来回晃动。','办公桌上也能腾出空间。'],
        单手开盖: ['手里提着东西的时候最明显。','拇指从盖侧向上拨。','另一只手不用腾出来。','关盖后有一个清楚的定位反馈。'],
        容量: ['对照两种常用杯型。','标线比只看外壳更直观。','带一份咖啡或热水都合适。','根据日常用量挑选。'],
        易清洗: ['先打开杯盖，看看部件结构。','把密封圈和内盖单独拆出来。','内壁用日常刷具就能扫到。','清洗后先晾干，再装回去。'],
        耐用: ['把杯子放在常用的桌面上。','近看边缘和外壁磨损。','碰撞后再复核盖子的开合。','具体表现要看使用强度。'],
      },
    },
    bag: {
      name: '城市通勤背包', prefix: 'QB', poster: 'bag-hero',
      points: [
        ['收纳分区',21,7400,222,5772], ['轻量',17,5400,162,4212],
        ['防泼水',14,4000,104,2704], ['电脑保护',11,3800,95,2755],
        ['肩带舒适',10,2900,65,1820], ['外观',6,1600,53,1484],
      ],
      scripts: {
        收纳分区: ['先把通勤要带的物件摆出来。','主袋放书本，夹层留给电脑。','前袋可以放随手要用的钥匙。','对照拍一遍拿取的顺序。'],
        轻量: ['空包先上秤。','放入当天需要的物件。','把重量变化和上肩画面放在一起看。','日常通勤不需要装得太满。'],
        防泼水: ['先拍室内干燥表面。','用少量清水观察水滴。','轻擦后检查表面。','拉链与接缝仍要避免久淋。'],
        电脑保护: ['打开靠背一侧的隔层。','电脑放入以后，给底部缓冲一个近景。','松紧带能固定位置。','不同尺寸要核对隔层大小。'],
        肩带舒适: ['先拍空包上肩。','再加入实际通勤的重量。','让镜头看到受力位置和肩带宽度。','调节后走一段看是否贴合。'],
        外观: ['用自然光拍正面和侧面。','展示面料与拉链的细节。','背在实际通勤服装上看比例。','最后补一个室内光线的画面。'],
      },
    },
  };
  const idsInUse = new Set(['QC-072','QC-058','QC-041','QC-137']);
  function distribute(total, n, seed) {
    if (!n) return [];
    const weights = Array.from({length:n}, (_, i) => 9 + (i * 17 + seed * 7) % 15);
    const sum = weights.reduce((a,b) => a+b,0);
    let accumulated = 0;
    return weights.map((w,i) => {
      const current = accumulated;
      accumulated += w;
      return Math.floor(total * accumulated / sum) - Math.floor(total * current / sum) + (i === n-1 ? total - Math.floor(total * accumulated / sum) : 0);
    });
  }
  const shot = (group) => ['cup-hero','cup-detail','cup-lifestyle'][group % 3];
  const timed = (lines, times=[0,3.2,6.4,9.8]) => lines.map((line,i) => [times[i],line]);
  const heroLines = timed(['这款随行杯我通勤用了一个月，','最让我放心的就是它的密封性。','倒过来放，包里也不会漏。','上下班、出差都能带，放包里很安心。']);
  const named = [
    { id:'QC-058', title:'通勤包实测', clicks:1260, orders:44, spend:1056, media:'cup-lifestyle', duration:14, lines:timed(['把装好水的随行杯放进通勤包。','重点拍侧袋和杯盖合上的位置。','走动后再检查杯口。','包里同时有文件和电脑。']) },
    { id:'QC-041', title:'摇晃不漏水', clicks:980, orders:32, spend:768, media:'cup-detail', duration:13, lines:timed(['先旋紧杯盖。','分别展示平放和倒放。','给袋内与杯口一个近景。','再打开杯盖核对密封位置。']) },
    { id:'QC-072', title:'倒置杯盖测试', clicks:1840, orders:68, spend:1564, media:'cup-hero', duration:15, lines:heroLines },
  ];
  const records = [];
  for (const [key, product] of Object.entries(products)) {
    let cursor = 1;
    const nextId = () => {
      while (idsInUse.has(product.prefix+'-'+String(cursor).padStart(3,'0'))) cursor += 1;
      const id = product.prefix+'-'+String(cursor++).padStart(3,'0');
      idsInUse.add(id);
      return id;
    };
    product.points.forEach(([point,n,clicks,orders,spend], g) => {
      const known = key==='cup' && g===0 ? named : [];
      const remaining = [clicks,orders,spend].map((v,i) => v-known.reduce((acc,d) => acc+d[['clicks','orders','spend'][i]],0));
      const values = remaining.map((v,i) => distribute(v,n-known.length,g*(i+2)));
      const titles = ['近景验证','通勤实测','细节展示','日常体验','镜头复盘','实物对照'];
      [...known, ...values[0].map((_,i) => ({
        id:nextId(), title:point+'·'+titles[i % titles.length]+' '+String(i+1).padStart(2,'0'),
        clicks:values[0][i], orders:values[1][i], spend:values[2][i],
        media:key==='cup' ? shot(g+i) : 'bag-hero',
        duration:key==='cup' ? [15,13,14][(g+i)%3] : 15,
        lines:timed(product.scripts[point]),
      }))].forEach((r,i) => {
        records.push({
          ...r, product:key, primary:point,
          secondary:key==='cup'&&g===0&&i===2 ? ['便携'] : [product.points[(g+1+i%2)%product.points.length][0]],
          account:i%3===0?'b':'a', age:1+(i*7+g*5)%29,
        });
      });
    });
    const reviewTotal = key==='cup' ? 12 : 8;
    for (let i=0; i<reviewTotal; i++) {
      const hero = i===0 && key==='cup';
      const point = product.points[i%product.points.length][0];
      records.push({
        id:hero?'QC-137':nextId(), title:hero?'杯盖结构特写':`${point} / 双卖点片段 ${i+1}`,
        product:key, primary:null, suggested:point, secondary:[product.points[(i+3)%product.points.length][0]],
        account:i%3===1?'b':'a', age:1+(i*5)%27,
        clicks:hero?420:210+i*47, orders:hero?10:4+i*2, spend:hero?240:160+i*37,
        lines:hero ? timed(['镜头先给杯盖结构。','手指沿着杯盖各部件的位置。','这里同时展示开盖和密封结构。','需要确认这条成片主要想验证什么。']) : timed(product.scripts[point]),
        media:hero?'cup-review':(key==='cup'?shot(i):'bag-hero'), duration:hero?12:(key==='cup'?[15,13,14][i%3]:15),
      });
    }
    for (let i=0; i<8; i++) {
      const point = product.points[i%product.points.length][0];
      records.push({id:nextId(),title:point+'·历史记录',product:key,primary:point,secondary:[],
        account:i%2?'b':'a',age:34+i*4,clicks:180+i*26,orders:4+i,spend:126+i*20,
        media:product.poster,duration:15,lines:timed(product.scripts[point])});
    }
  }
  return { products, records, dateEnd:'2026-12-03' };
})();

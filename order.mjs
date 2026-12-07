export const themes = {
  gold: { name: '黑金', en: 'Gilded Night', color: '#ddb27a' },
  rose: { name: '粉金', en: 'Rosy Wishes', color: '#eab1ad' },
  ice: { name: '冰雪蓝', en: 'Winter Glimmer', color: '#97bbdb' },
  violet: { name: '星河紫', en: 'Starlit Violet', color: '#b5a0de' }
};

export const music = {
  eve: '平安夜微光',
  winter: '冬日回信',
  still: '雪落之后'
};

export const effects = {
  snow: '飘雪', stars: '星空', bloom: '辉光',
  trails: '流光', ornaments: '装饰光点', mist: '星云薄雾'
};

export const features = {
  gestures: '摄像头手势', photos: '照片展示', box: '礼物盒', letter: '电子情书', music: '背景配乐',
  intro: '开场动画', outro: '结尾动画'
};

const on = (map) => Object.fromEntries(Object.keys(map).map((key) => [key, true]));

export function newGift() {
  return {
    to: '', from: '', message: '', letter: '', theme: 'gold', music: 'eve',
    photos: [], effects: on(effects), features: on(features), introText: '', outroText: ''
  };
}

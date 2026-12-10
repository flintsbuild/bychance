import {scoreAnswers} from './quiz.js';

const cast = {
  a: {
    name:'Maya Rivera', handle:'mayamakes', age:27, location:'Brooklyn, NY',
    gender:'woman', showMe:'men',
    bio:'Ceramicist with clay on my sleeves and a list of tiny cinemas I want to try. My favorite dates end up taking the long way home.',
    interests:['Pottery','Indie cinema','Urban sketching','Coffee'],
    prompt:'A perfect Sunday starts with…',
    answer:'Pulling a crooked mug off the wheel, finding a good cortado, and getting lost in the used bookstore a block from home.',
    photos:['/images/personas/maya-1.jpg','/images/personas/maya-2.jpg','/images/personas/maya-3.jpg'],
    quizAnswers:['I','N','F','J','I','N','F','J','I','S']
  },
  b: {
    name:'Leo Park', handle:'leomakesdinner', age:29, location:'Brooklyn, NY',
    gender:'man', showMe:'women',
    bio:'Designer by day, enthusiastic dumpling folder by night. I’m happiest at a tiny gig or cooking for a table that’s one chair too small.',
    interests:['Design','Home cooking','Live music','Neighborhood walks'],
    prompt:'Ask me about…',
    answer:'The dumpling recipe my aunt taught me over video. She could tell my dough was too dry from three time zones away.',
    photos:['/images/personas/leo-1.jpg','/images/personas/leo-2.jpg','/images/personas/leo-3.jpg'],
    quizAnswers:['E','N','T','P','I','N','T','P','E','N']
  }
};

export function getDemoPersona(seat) {
  const person=cast[seat];
  if(!person)throw Error('This demo invitation does not include a valid seat.');
  return {...structuredClone(person),type:scoreAnswers(person.quizAnswers),photo:person.photos[0]};
}

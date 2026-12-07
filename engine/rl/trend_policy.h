#ifndef LF_TREND_POLICY_H
#define LF_TREND_POLICY_H
#include <stdint.h>
#define LF_TREND_STATES 3780u
#define LF_TREND_ACTIONS 5u
typedef struct { unsigned last_bin,lost_ticks,previous_action,entry_turn,count,next; int sum,ring[20]; } lf_trend_history;
static inline void lf_trend_reset(lf_trend_history *h){unsigned i;h->last_bin=4;h->lost_ticks=0;h->previous_action=2;h->entry_turn=3;h->count=0;h->next=0;h->sum=0;for(i=0;i<20;i++)h->ring[i]=0;}
static inline unsigned lf_trend_mean_bin(const lf_trend_history *h){
    static const int limits[6]={-600,-250,-50,50,250,600};unsigned i;
    if(!h->count)return 3;
    for(i=0;i<6;i++)if(h->sum<limits[i]*(int)h->count)return i;
    return 6;
}
static inline void lf_trend_record_action(lf_trend_history *h,unsigned action){
    static const int yaw[5]={-850,-420,0,420,850};
    if(action>=5)action=2;
    h->previous_action=action;
    if(h->count==20)h->sum-=h->ring[h->next];else h->count++;
    h->ring[h->next]=yaw[action];h->sum+=yaw[action];h->next=(h->next+1)%20;
}
static inline unsigned lf_trend_pack(unsigned bin,unsigned age,unsigned action,unsigned entry){return ((bin*6+age)*5+action)*7+entry;}
static inline unsigned lf_trend_observe(const int sensors[7],lf_trend_history *h){
    unsigned i,total=0,bin,age;int weighted=0;
    for(i=0;i<7;i++){int v=sensors[i];if(v<0)v=0;if(v>1000)v=1000;total+=(unsigned)v;weighted+=(3-(int)i)*v;}
    if(total>300){int b=(weighted*4)/(3*(int)total)+4;if(b<0)b=0;if(b>8)b=8;bin=(unsigned)b;h->last_bin=bin;h->lost_ticks=0;h->entry_turn=lf_trend_mean_bin(h);}
    else{if(h->lost_ticks==0)h->entry_turn=lf_trend_mean_bin(h);if(h->lost_ticks<10000)h->lost_ticks++;bin=9+h->last_bin;}
    age=h->lost_ticks==0?0:h->lost_ticks<10?1:h->lost_ticks<40?2:h->lost_ticks<80?3:h->lost_ticks<150?4:5;
    return lf_trend_pack(bin,age,h->previous_action,h->entry_turn);
}
static inline unsigned lf_trend_base_state(unsigned state){unsigned s,action,age,bin;if(state>=LF_TREND_STATES)return 0;s=state/7;action=s%5;s/=5;age=s%6;bin=s/6;return (bin*4+(age<3?age:3))*5+action;}
static inline unsigned lf_trend_action(const int32_t q[LF_TREND_STATES][LF_TREND_ACTIONS],unsigned state){unsigned a,best=2;if(state>=LF_TREND_STATES)return best;for(a=0;a<5;a++)if(q[state][a]>q[state][best])best=a;return best;}
#endif

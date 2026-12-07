#ifndef LF_RL_POLICY_H
#define LF_RL_POLICY_H
#include <stdint.h>
#define LF_RL_STATES 360
#define LF_RL_ACTIONS 5
typedef struct { unsigned last_bin,lost_ticks,previous_action; } lf_rl_history;
static inline void lf_rl_reset(lf_rl_history *h){h->last_bin=4;h->lost_ticks=0;h->previous_action=2;}
static inline unsigned lf_rl_state(const int sensors[7],lf_rl_history *h){
 unsigned i,total=0;int weighted=0;unsigned bin,age;
 for(i=0;i<7;i++){total+=(unsigned)sensors[i];weighted+=(3-(int)i)*sensors[i];}
 if(total>300){int b=(int)((weighted*4)/(3*(int)total))+4;if(b<0)b=0;if(b>8)b=8;bin=(unsigned)b;h->last_bin=bin;h->lost_ticks=0;}
 else{if(h->lost_ticks<10000)h->lost_ticks++;bin=9+h->last_bin;}
 age=h->lost_ticks==0?0:h->lost_ticks<10?1:h->lost_ticks<40?2:3;
 return (bin*4+age)*5+h->previous_action;
}
static inline double lf_rl_omega(unsigned action){static const double yaw[5]={-.85,-.42,0,.42,.85};return yaw[action<5?action:2];}
static inline void lf_rl_record_action(lf_rl_history*h,unsigned action){h->previous_action=action<5?action:2;}
#include "policy_table.h"
static inline unsigned lf_rl_action(unsigned state){unsigned a,best=2;if(state>=LF_RL_STATES)return best;for(a=0;a<5;a++)if(lf_rl_q[state][a]>lf_rl_q[state][best])best=a;return best;}
#endif

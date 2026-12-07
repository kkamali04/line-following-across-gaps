/* New observable trend adapter; original dynamics/reward remain unchanged. */
#include "env.c"
#include "trend_policy.h"
static lf_trend_history trend_history;
static unsigned trend_cached_state;
static unsigned trend_observe(void){int values[7];unsigned i;for(i=0;i<7;i++)values[i]=rl_sensor(i);trend_cached_state=lf_trend_observe(values,&trend_history);return trend_cached_state;}
unsigned trend_reset(unsigned seed,int track,double gap,double offset,double heading,double bias,int noise){rl_reset(seed,track,gap,offset,heading,bias,noise);lf_trend_reset(&trend_history);return trend_observe();}
unsigned trend_step(int action,int model_based){if(rl_done())return trend_cached_state;rl_step(action,model_based);lf_trend_record_action(&trend_history,(unsigned)action);return trend_observe();}
unsigned trend_state(void){return trend_cached_state;}
unsigned trend_state_count(void){return LF_TREND_STATES;}
unsigned trend_observation_version(void){return 1;}

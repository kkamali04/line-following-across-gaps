#ifndef LF_SEARCH_SUPERVISOR_V3_H
#define LF_SEARCH_SUPERVISOR_V3_H
#include <math.h>
#include <string.h>

/* Experimental programmed search, not a learned policy or measured odometry. */
enum {LF_SEARCH_TRACK,LF_SEARCH_CIRCLE,LF_SEARCH_ADVANCE,LF_SEARCH_STOP};
enum {LF_SEARCH_OK,LF_SEARCH_TIME,LF_SEARCH_DISTANCE,LF_SEARCH_PHASES,LF_SEARCH_CLOCK,LF_SEARCH_CONFIG};
typedef struct {
 double track_mm,max_speed,lag_s,pitch_mm,speed,yaw,advance_mm,max_seconds,max_travel_mm,max_dt;
 unsigned max_circles,confirm_samples;
} lf_search_config;
typedef struct {unsigned time_ms;int sensors[7],applied_left,applied_right;} lf_search_observation;
typedef struct {
 double x,y,heading,net_turn,absolute_turn,travel,vl,vr,phase_heading,phase_travel,loss_travel;
 unsigned previous_ms,loss_ms,confirm,circles,phase,stop_reason;
 int initialized,direction;
} lf_search_state;
typedef struct {int owns,left,right,visible,aligned;} lf_search_output;
static inline lf_search_config lf_search_defaults(void){
 lf_search_config c={140,300,.12,8,155,.85,200,45,7000,.1,4,8};return c;
}
static inline void lf_search_reset(lf_search_state *s){memset(s,0,sizeof *s);s->direction=1;}
static inline int lf_search_pwm(double speed,double maxspeed){double p=1000*speed/maxspeed;return (int)lround(p>1000?1000:p< -1000?-1000:p);}
static inline lf_search_output lf_search_step(lf_search_state *s,const lf_search_config *c,const lf_search_observation *o){
 lf_search_output out={0,0,0,0,0};double total=0,weighted=0;unsigned i;
 int valid=isfinite(c->track_mm)&&c->track_mm>0&&isfinite(c->max_speed)&&c->max_speed>0&&isfinite(c->lag_s)&&c->lag_s>=0&&isfinite(c->pitch_mm)&&c->pitch_mm>0&&isfinite(c->speed)&&c->speed>0&&isfinite(c->yaw)&&c->yaw>0&&isfinite(c->advance_mm)&&c->advance_mm>0&&isfinite(c->max_seconds)&&c->max_seconds>0&&isfinite(c->max_travel_mm)&&c->max_travel_mm>0&&isfinite(c->max_dt)&&c->max_dt>0&&c->confirm_samples&&c->max_circles;
 if(!valid){s->phase=LF_SEARCH_STOP;s->stop_reason=LF_SEARCH_CONFIG;}
 if(s->initialized&&valid&&s->stop_reason!=LF_SEARCH_CLOCK){
  if(o->time_ms<=s->previous_ms||(o->time_ms-s->previous_ms)/1000.>c->max_dt){s->phase=LF_SEARCH_STOP;s->stop_reason=LF_SEARCH_CLOCK;}
  else{double dt=(o->time_ms-s->previous_ms)/1000.,a=c->lag_s?1-exp(-dt/c->lag_s):1,v,w;
   int l=o->applied_left>1000?1000:o->applied_left< -1000?-1000:o->applied_left,r=o->applied_right>1000?1000:o->applied_right< -1000?-1000:o->applied_right;
   s->vl+=a*(l*c->max_speed/1000.-s->vl);s->vr+=a*(r*c->max_speed/1000.-s->vr);
   v=(s->vl+s->vr)/2;w=(s->vr-s->vl)/c->track_mm;
   s->x+=v*cos(s->heading+w*dt/2)*dt;s->y+=v*sin(s->heading+w*dt/2)*dt;
   s->heading+=w*dt;s->net_turn+=w*dt;s->absolute_turn+=fabs(w*dt);s->travel+=fabs(v)*dt;
  }
 }
 s->initialized=1;s->previous_ms=o->time_ms;
 for(i=0;i<7;i++){int v=o->sensors[i];if(v<0)v=0;if(v>1000)v=1000;total+=v;weighted+=(3-(int)i)*c->pitch_mm*v;}
 out.visible=total>300;out.aligned=out.visible&&fabs(weighted/total)<=12;
 if(s->phase==LF_SEARCH_TRACK&&!out.visible){s->phase=LF_SEARCH_CIRCLE;s->loss_ms=o->time_ms;s->phase_heading=s->heading;s->phase_travel=s->travel;s->loss_travel=s->travel;s->confirm=0;}
 if(s->phase!=LF_SEARCH_TRACK&&s->phase!=LF_SEARCH_STOP){
  if((o->time_ms-s->loss_ms)/1000.>=c->max_seconds){s->phase=LF_SEARCH_STOP;s->stop_reason=LF_SEARCH_TIME;}
  else if(s->travel-s->loss_travel>=c->max_travel_mm){s->phase=LF_SEARCH_STOP;s->stop_reason=LF_SEARCH_DISTANCE;}
  else{
   s->confirm=out.aligned?s->confirm+1:0;
   if(s->confirm>=c->confirm_samples){s->phase=LF_SEARCH_TRACK;s->confirm=0;}
   else if(!out.visible&&s->phase==LF_SEARCH_CIRCLE&&s->direction*(s->heading-s->phase_heading)>=6.283185307179586){
    s->circles++;s->phase=LF_SEARCH_ADVANCE;s->phase_travel=s->travel;
    if(s->circles>=c->max_circles){s->phase=LF_SEARCH_STOP;s->stop_reason=LF_SEARCH_PHASES;}
   }else if(!out.visible&&s->phase==LF_SEARCH_ADVANCE&&s->travel-s->phase_travel>=c->advance_mm){
    s->direction=-s->direction;s->phase=LF_SEARCH_CIRCLE;s->phase_heading=s->heading;s->phase_travel=s->travel;
   }
  }
 }
 if(s->phase==LF_SEARCH_STOP){out.owns=1;return out;}
 /* Current signal gets provisional Q steering while alignment is confirmed. */
 if(s->phase!=LF_SEARCH_TRACK&&!out.visible){double w=s->phase==LF_SEARCH_CIRCLE?s->direction*c->yaw:0;out.owns=1;out.left=lf_search_pwm(c->speed-w*c->track_mm/2,c->max_speed);out.right=lf_search_pwm(c->speed+w*c->track_mm/2,c->max_speed);}
 return out;
}
#endif

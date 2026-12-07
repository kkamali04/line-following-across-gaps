/* Extended experiments. Preserve the frozen v1 scorer and its shipped bundle. */
#define main lf_v1_simulator_main
#include "simulator.c"
#undef main
#include "../ml/model.h"
#ifndef LF_RL_ENV_BUILD
#include "../rl/policy.h"
#endif

typedef struct { Config plant; const char *kind; double offset,heading,bias,noise; int learned,use_rl; } Experiment;
typedef struct {
    Controller base;
    Pose line;
    double tangent,curvature;
    int have_line,prev_peak,prev_mean,prior2_peak,history;
    int raw_visible,ml_visible,confirmed;
    int64_t margin;
    unsigned rl_state,rl_action;
#ifndef LF_RL_ENV_BUILD
    lf_rl_history rl_history;
#endif
} Pilot;

static double tape_y(const Experiment *e,double x){
    double u=fmax(0,x-80);
    if(!strcmp(e->kind,"left_curve"))return u*u/1800;
    if(!strcmp(e->kind,"right_curve"))return -u*u/1800;
    if(!strcmp(e->kind,"s_curve"))return 70*sin(x*6.283185307179586/900);
    return 0;
}
static double tape_slope(const Experiment *e,double x){
    if(!strcmp(e->kind,"left_curve"))return fmax(0,x-80)/900;
    if(!strcmp(e->kind,"right_curve"))return -fmax(0,x-80)/900;
    if(!strcmp(e->kind,"s_curve"))return 70*6.283185307179586/900*cos(x*6.283185307179586/900);
    return 0;
}
static void sensor_world(const Config *c,Pose p,int i,double *x,double *y){
    double side=(3.0-i)*c->pitch;
    *x=p.x+c->forward*cos(p.h)-side*sin(p.h);
    *y=p.y+c->forward*sin(p.h)+side*cos(p.h);
}
static void sample_track(const Experiment *e,Pose p,int readings[7],int ink[7],unsigned *rng){
    int i;const Config *c=&e->plant;
    for(i=0;i<7;i++){
        double x,y,dist,intensity,slope;int noise;
        sensor_world(c,p,i,&x,&y);slope=tape_slope(e,x);
        dist=fabs(y-tape_y(e,x))/sqrt(1+slope*slope);
        intensity=x>=c->start&&x<c->start+c->gap?0:clamp((c->tape/2+2-dist)/4,0,1)*1000;
        ink[i]=(int)lround(intensity);
        noise=(int)(random32(rng)%(unsigned)(2*e->noise+1))-(int)e->noise;
        readings[i]=(int)clamp(lround(intensity)+noise,0,1000);
    }
}
/* The pilot receives observations and a model configuration, never track/true pose. */
static int pilot_step(Pilot *p,const ControllerConfig *cfg,const Observation *o,int baseline,int learned,lf_scorer scorer,void *context,Command *cmd){
    unsigned i,c;double weighted=0,total=0,omega=0,v=155,lateral=0;int peak=0;
    memset(cmd,0,sizeof(*cmd));
    move(&p->base.estimate,o->previous_left*cfg->max_speed/1000,o->previous_right*cfg->max_speed/1000,cfg->width,cfg->dt);
    for(i=0;i<7;i++){total+=o->sensors[i];weighted+=(3.0-i)*cfg->pitch*o->sensors[i];if(o->sensors[i]>peak)peak=o->sensors[i];}
    p->margin=lf_ml_margin(o->sensors,p->prev_peak,p->prev_mean,p->prior2_peak);
    p->ml_visible=lf_ml_predict(o->sensors,p->prev_peak,p->prev_mean,p->prior2_peak);
    p->raw_visible=total>300;
    /* A history-based prediction cannot confirm tape without current signal. */
    cmd->visible=learned&&p->history>=2?(p->ml_visible&&p->raw_visible):p->raw_visible;
    p->prior2_peak=p->prev_peak;p->prev_peak=peak;p->prev_mean=(int)(total/7);p->history++;
    if(cmd->visible){
        Pose observed;
        lateral=total?weighted/total:0;
        observed.x=p->base.estimate.x+cfg->forward*cos(p->base.estimate.h)-lateral*sin(p->base.estimate.h);
        observed.y=p->base.estimate.y+cfg->forward*sin(p->base.estimate.h)+lateral*cos(p->base.estimate.h);observed.h=0;
        omega=clamp(lateral*0.022,-0.85,0.85);
        if(!p->have_line){p->line=observed;p->tangent=p->base.estimate.h;p->have_line=1;}
        /* Fit a local tangent/curvature from separated observed points, not the map. */
        if(!p->base.recovering){
            double dx=observed.x-p->line.x,dy=observed.y-p->line.y,distance=hypot(dx,dy);
            if(distance>=18){double tangent=atan2(dy,dx),delta=atan2(sin(tangent-p->tangent),cos(tangent-p->tangent));p->curvature=clamp(.8*p->curvature+.2*delta/distance,-.008,.008);p->tangent=tangent;p->line=observed;}
        }
        if(p->base.recovering){
            if(fabs(lateral)<=12)p->base.found++;else p->base.found=0;
            if(p->base.found>=8){p->base.recovering=0;p->confirmed=1;p->line=observed;p->tangent=p->base.estimate.h;}
        }
    }else{
        /* With no observed line yet, do not invent its location or drive blind. */
        if(!p->have_line){p->base.recovering=1;return 0;}
        p->base.recovering=1;p->base.found=0;p->confirmed=0;cmd->decision=1;cmd->input.input_id=++p->base.id;
        for(c=0;c<3;c++){
            Pose forecast=p->base.estimate;double turn=c==1?.65:c==2?-.65:0;
            cmd->input.effort[c]=c==0?0:10000;
            for(i=0;i<LF_HORIZON;i++){
                double dx,dy,along,error;
                move(&forecast,v-turn*cfg->width/2,v+turn*cfg->width/2,cfg->width,.01);cmd->paths[c][i]=forecast;
                dx=forecast.x+cfg->forward*cos(forecast.h)-p->line.x;dy=forecast.y+cfg->forward*sin(forecast.h)-p->line.y;
                along=dx*cos(p->tangent)+dy*sin(p->tangent);
                error=-dx*sin(p->tangent)+dy*cos(p->tangent)-.5*p->curvature*along*along;
                cmd->input.lateral[c][i]=quantize(error);
            }
        }
        lf_score(&cmd->input,&cmd->reference,NULL);
        if(scorer(&cmd->input,&cmd->result,context))return -1;
        if(cmd->result.input_id!=cmd->reference.input_id||cmd->result.winner!=cmd->reference.winner){errno=EILSEQ;return -1;}
        for(c=0;c<3;c++)if(cmd->result.scores[c]!=cmd->reference.scores[c]){errno=EILSEQ;return -1;}
        omega=baseline?0:cmd->result.winner==1?.65:cmd->result.winner==2?-.65:0;
    }
    cmd->left=(int)lround(clamp((v-omega*cfg->width/2)*1000/cfg->max_speed,-1000,1000));
    cmd->right=(int)lround(clamp((v+omega*cfg->width/2)*1000/cfg->max_speed,-1000,1000));
    return 0;
}

#ifndef LF_RL_ENV_BUILD
/* Frozen Q table chooses every steering action; there is no heuristic fallback. */
static void pilot_rl_step(Pilot *p,const ControllerConfig *cfg,const Observation *o,Command *cmd){
    unsigned i;double total=0,weighted=0,lateral=0,omega;int peak=0;
    memset(cmd,0,sizeof(*cmd));
    move(&p->base.estimate,o->previous_left*cfg->max_speed/1000,o->previous_right*cfg->max_speed/1000,cfg->width,cfg->dt);
    for(i=0;i<7;i++){total+=o->sensors[i];weighted+=(3.0-i)*cfg->pitch*o->sensors[i];if(o->sensors[i]>peak)peak=o->sensors[i];}
    p->margin=lf_ml_margin(o->sensors,p->prev_peak,p->prev_mean,p->prior2_peak);p->ml_visible=p->margin>=0;p->raw_visible=total>300;cmd->visible=p->raw_visible;
    p->prior2_peak=p->prev_peak;p->prev_peak=peak;p->prev_mean=(int)(total/7);p->history++;
    p->rl_state=lf_rl_state(o->sensors,&p->rl_history);p->rl_action=lf_rl_action(p->rl_state);omega=lf_rl_omega(p->rl_action);lf_rl_record_action(&p->rl_history,p->rl_action);
    if(!cmd->visible){p->base.recovering=1;p->base.found=0;p->confirmed=0;}
    else if(p->base.recovering){lateral=weighted/total;if(fabs(lateral)<=12)p->base.found++;else p->base.found=0;if(p->base.found>=8){p->base.recovering=0;p->confirmed=1;}}
    cmd->left=(int)lround((155-omega*cfg->width/2)*1000/cfg->max_speed);cmd->right=(int)lround((155+omega*cfg->width/2)*1000/cfg->max_speed);
}
#endif

#ifndef LF_RL_ENV_BUILD
int main(int argc,char **argv){
    Experiment e={{140,66,55,8,5,300,.12,.012,18,180,240,.02,12,454,0},"straight",4,0,.012,10,0,0};
    Pilot pilot;ControllerConfig cfg;Pose truth;Command cmd;Observation obs;FILE *out=stdout;
    const char *id="experiment",*backend="portable_c";unsigned tick,rng,stable=0;int ink[7],j,previous_visible=1,saw_loss=0,success=0;double vl=0,vr=0;
    lf_scorer scorer=lf_score;void *context=NULL;
#ifdef LF_ENABLE_FPGA
    lf_fpga_backend *hardware=NULL;
#endif
    memset(&pilot,0,sizeof pilot);memset(&obs,0,sizeof obs);
#ifndef LF_RL_ENV_BUILD
    lf_rl_reset(&pilot.rl_history);
#endif
    for(j=1;j<argc;j++){
        if(!strcmp(argv[j],"--straight-only")){e.plant.baseline=1;continue;}
        if(!strcmp(argv[j],"--learned")){e.learned=1;continue;}
#ifndef LF_RL_ENV_BUILD
        if(!strcmp(argv[j],"--rl")){e.use_rl=1;continue;}
#endif
        if(j+1>=argc){fprintf(stderr,"missing option value\n");return 2;}
        if(!strcmp(argv[j],"--profile")){if(profile(&e.plant,argv[++j]))return 2;e.bias=e.plant.bias;}
        else if(!strcmp(argv[j],"--seed"))e.plant.seed=(unsigned)strtoul(argv[++j],NULL,10);
        else if(!strcmp(argv[j],"--gap-mm"))e.plant.gap=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--track"))e.kind=argv[++j];
        else if(!strcmp(argv[j],"--offset-mm"))e.offset=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--heading-deg"))e.heading=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--motor-bias"))e.bias=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--noise"))e.noise=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--duration-s"))e.plant.timeout=strtod(argv[++j],NULL);
        else if(!strcmp(argv[j],"--run-id"))id=argv[++j];
        else if(!strcmp(argv[j],"--output")){out=fopen(argv[++j],"w");if(!out){perror("output");return 2;}}
        else if(!strcmp(argv[j],"--backend"))backend=argv[++j];
        else{fprintf(stderr,"unknown option %s\n",argv[j]);return 2;}
    }
    if(strcmp(e.kind,"straight")&&strcmp(e.kind,"left_curve")&&strcmp(e.kind,"right_curve")&&strcmp(e.kind,"s_curve")){fprintf(stderr,"unknown track\n");return 2;}
    if(!isfinite(e.plant.gap)||e.plant.gap<1||e.plant.gap>5000||!isfinite(e.offset)||fabs(e.offset)>40||!isfinite(e.heading)||fabs(e.heading)>30||!isfinite(e.bias)||fabs(e.bias)>.3||!isfinite(e.noise)||e.noise<0||e.noise>200){fprintf(stderr,"invalid experiment\n");return 2;}
    if(!isfinite(e.plant.width)||e.plant.width<=0||e.plant.width>1000||!isfinite(e.plant.diameter)||e.plant.diameter<=0||!isfinite(e.plant.forward)||e.plant.forward<=0||e.plant.forward>300||!isfinite(e.plant.pitch)||e.plant.pitch<=0||e.plant.pitch>100||!isfinite(e.plant.height)||e.plant.height<0||!isfinite(e.plant.max_speed)||e.plant.max_speed<=155||e.plant.max_speed>2000||!isfinite(e.plant.dt)||e.plant.dt<.001||e.plant.dt>.1||!isfinite(e.plant.timeout)||e.plant.timeout<=0||e.plant.timeout>120||!isfinite(e.plant.lag)||e.plant.lag<0||e.plant.lag>5||!isfinite(e.plant.tape)||e.plant.tape<=0||!isfinite(e.plant.start)||e.plant.start<0){fprintf(stderr,"invalid profile bounds\n");return 2;}
    if(strcmp(backend,"portable_c")&&strcmp(backend,"fpga")){fprintf(stderr,"unknown backend\n");return 2;}
    if(e.use_rl&&(e.learned||e.plant.baseline||strcmp(backend,"portable_c"))){fprintf(stderr,"RL steering is a separate CPU policy, not the FPGA scorer or learned detector mode\n");return 2;}
    if(!strcmp(backend,"fpga")){
#ifdef LF_ENABLE_FPGA
        if(lf_fpga_open(&hardware)){perror("FPGA open");return 3;}scorer=lf_fpga_score;context=hardware;
#else
        fprintf(stderr,"FPGA backend requires target build\n");return 3;
#endif
    }
    e.plant.bias=e.bias;truth.x=0;truth.y=tape_y(&e,0)+e.offset;truth.h=atan(tape_slope(&e,0))+e.heading*3.141592653589793/180;
    /* Independent local pose prior: do not copy actual offset or map tangent. */
    pilot.base.estimate.x=0;pilot.base.estimate.y=0;pilot.base.estimate.h=0;
    cfg.width=e.plant.width;cfg.forward=e.plant.forward;cfg.pitch=e.plant.pitch;cfg.max_speed=e.plant.max_speed;cfg.dt=e.plant.dt;rng=e.plant.seed;
    prefix(out,"metadata",id);fprintf(out,",\"simulation_version\":2,\"source\":\"simulation\",\"execution_arch\":\"%s\",\"seed\":%u,\"step_ms\":%.3f,\"controller\":\"%s\",\"scorer_backend\":\"%s\",\"detector\":\"%s\",\"vehicle\":{\"calibration\":\"assumed\",\"wheel_track_mm\":%.1f,\"wheel_diameter_mm\":%.1f,\"sensor_forward_mm\":%.1f,\"sensor_pitch_mm\":%.1f,\"sensor_height_mm\":%.1f,\"max_speed_mm_s\":%.1f,\"motor_lag_s\":%.3f,\"right_motor_bias\":%.4f},\"track\":{\"kind\":\"%s\",\"tape_mm\":%.1f,\"gap_start_mm\":%.1f,\"gap_mm\":%.1f,\"line_y_mm\":0,\"curve_radius_mm\":900,\"s_amplitude_mm\":70,\"s_wavelength_mm\":900},\"initial_offset_mm\":%.3f,\"initial_heading_deg\":%.3f,\"sensor_noise\":%.1f,\"reacquisition_rule\":\"8 consecutive detected ticks with sensor centroid within 12mm; success requires 2s continued tracking\"}\n",
#if defined(__arm__) || defined(__aarch64__)
    "ARM",
#else
    "x86_64",
#endif
    e.plant.seed,e.plant.dt*1000,e.use_rl?"rl":e.learned?"learned":e.plant.baseline?"straight_only":"recovery",backend,e.learned?"trained_logistic_synthetic_v1":"threshold",e.plant.width,e.plant.diameter,e.plant.forward,e.plant.pitch,e.plant.height,e.plant.max_speed,e.plant.lag,e.bias,e.kind,e.plant.tape,e.plant.start,e.plant.gap,e.offset,e.heading,e.noise);
    /* Separate record identifies duration and policy without changing scorer ABI. */
#ifndef LF_RL_ENV_BUILD
    prefix(out,"policy",id);fprintf(out,",\"timeout_s\":%.3f,\"steering\":\"%s\",\"policy_id\":%s",e.plant.timeout,e.use_rl?"trained_q_learning":"hand_written",e.use_rl?"\""LF_RL_POLICY_ID"\"":"null");fprintf(out,"}\n");
#endif
    for(tick=0;tick<(unsigned)ceil(e.plant.timeout/e.plant.dt);tick++){
        unsigned ms=(unsigned)lround(tick*e.plant.dt*1000);int was_confirmed=pilot.confirmed;obs.time_ms=ms;sample_track(&e,truth,obs.sensors,ink,&rng);
#ifndef LF_RL_ENV_BUILD
        if(e.use_rl)pilot_rl_step(&pilot,&cfg,&obs,&cmd);else
#endif
        if(pilot_step(&pilot,&cfg,&obs,e.plant.baseline,e.learned,scorer,context,&cmd)){perror("scorer mismatch or failure");return 3;}
        if(previous_visible&&!cmd.visible){event(out,id,tick,ms,"line_lost");saw_loss=1;}
        if(!previous_visible&&cmd.visible)event(out,id,tick,ms,"line_found");
        previous_visible=cmd.visible;
        if(pilot.confirmed&&!was_confirmed)event(out,id,tick,ms,"reacquired");
        if(cmd.decision)decision(out,id,tick,ms,&cmd,e.plant.baseline,!strcmp(backend,"fpga"));
#ifndef LF_RL_ENV_BUILD
        if(e.use_rl){unsigned a;prefix(out,"rl_decision",id);fprintf(out,",\"tick\":%u,\"time_ms\":%u,\"state\":%u,\"action\":%u,\"omega_rad_s\":%.3f,\"q_milli\":[",tick,ms,pilot.rl_state,pilot.rl_action,lf_rl_omega(pilot.rl_action));for(a=0;a<LF_RL_ACTIONS;a++)fprintf(out,"%s%d",a?",":"",lf_rl_q[pilot.rl_state][a]);fprintf(out,"]}\n");}
#endif
        prefix(out,"tick",id);fprintf(out,",\"tick\":%u,\"time_ms\":%u,\"true_pose\":",tick,ms);pose(out,truth);fprintf(out,",\"estimated_pose\":");pose(out,pilot.base.estimate);
        fprintf(out,",\"sensors\":[");for(j=0;j<7;j++)fprintf(out,"%s%d",j?",":"",obs.sensors[j]);
        fprintf(out,"],\"sensor_positions\":[");for(j=0;j<7;j++){double x,y;sensor_world(&e.plant,truth,j,&x,&y);fprintf(out,"%s{\"x_mm\":%.6f,\"y_mm\":%.6f,\"ideal_reflectance\":%d}",j?",":"",x,y,ink[j]);}
        fprintf(out,"],\"line_visible\":%s,\"raw_line_visible\":%s,\"ml_line_visible\":%s,\"ml_margin\":\"%"PRId64"\",\"reacquired_ticks\":%d,\"mode\":\"%s\",\"motor_commands\":{\"left\":%d,\"right\":%d},\"wheel_speeds\":{\"left\":%.6f,\"right\":%.6f}}\n",cmd.visible?"true":"false",pilot.raw_visible?"true":"false",pilot.ml_visible?"true":"false",pilot.margin,pilot.base.found,pilot.base.recovering?"recovering":pilot.confirmed?"reacquired":"tracking",cmd.left,cmd.right,vl,vr);
        if(saw_loss&&!pilot.base.recovering&&cmd.visible)stable++;else stable=0;
        if(stable>1&&(stable-1)*e.plant.dt>=2){success=1;break;}
        {double alpha=e.plant.lag==0?1:1-exp(-e.plant.dt/e.plant.lag);vl+=alpha*(cmd.left*e.plant.max_speed/1000-vl);vr+=alpha*(cmd.right*e.plant.max_speed/1000*(1+e.bias)-vr);move(&truth,vl,vr,e.plant.width,e.plant.dt);}
        obs.previous_left=cmd.left;obs.previous_right=cmd.right;
    }
    if(!success)event(out,id,tick,(unsigned)lround(tick*e.plant.dt*1000),"timeout");
    prefix(out,"outcome",id);fprintf(out,",\"success\":%s,\"reason\":\"%s\",\"reacquired_ticks\":%d,\"controller\":\"%s\",\"gap_mm\":%.1f}\n",success?"true":"false",success?"two_seconds_tracking_after_confirmed_reacquisition":"timeout",pilot.base.found,e.use_rl?"rl":e.learned?"learned":e.plant.baseline?"straight_only":"recovery",e.plant.gap);
    if(out!=stdout)fclose(out);
#ifdef LF_ENABLE_FPGA
    if(hardware)lf_fpga_close(hardware);
#endif
    return 0;
}
#endif

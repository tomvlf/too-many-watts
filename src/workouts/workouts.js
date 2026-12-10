/**
 * Bundled workout recipes written as ZWO XML text, not recorded activities or automatically
 * suitable prescriptions. Tags such as Warmup, SteadyState and IntervalsT describe timed work;
 * Duration is seconds and cycling Power is a fraction of FTP (0.65 means 65%). Cadence, when
 * supplied, is revolutions per minute. The player parser is zwo.js; the Coach separately
 * filters/fits eligible recipes. Keep author credits and recipe contents intact. Catalogue ordering
 * determines builtin-<index> IDs. Third-party recipes appended below keep their original author
 * credit plus source repository and license in the <author> field.
 */

let workouts = [
        `<workout_file>
    <author>Marinov</author>
    <name>Dijon</name>
    <category>VO2 Max</category>
    <description>60/60s or 60 sec ON at 121% of FTP followed by 60 sec OFF. In 2 groups by 8 reps each.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="120" PowerLow="0.32" PowerHigh="0.39"/>
        <SteadyState Duration="60" Power="0.39"/>
        <SteadyState Duration="60" Power="0.47"/>
        <SteadyState Duration="60" Power="0.55"/>
        <SteadyState Duration="60" Power="0.63"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="0.98" OffPower="0.63"/>
        <SteadyState Duration="120" Power="0.5"/>
        <IntervalsT Repeat="8" OnDuration="60" OffDuration="60" OnPower="1.21" OffPower="0.44"/>
        <SteadyState Duration="300" Power="0.40"/>
        <IntervalsT Repeat="8" OnDuration="60" OffDuration="60" OnPower="1.21" OffPower="0.44"/>
        <SteadyState Duration="300" Power="0.40"/>
        <Cooldown Duration="300" PowerLow="0.39" PowerHigh="0.32"/>
    </workout>
</workout_file>
`,
`<workout_file>
    <author>Marinov</author>
    <name>Chili Pepper</name>
    <category>VO2 Max</category>
    <description> NOTE: This is mixed mode workout with slope targets in the main interval groups. 40/20s or 40 sec ON at 121% of FTP followed by 20 sec OFF, in 2 groups by 10 reps each.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="120" PowerLow="0.32" PowerHigh="0.39"/>
        <SteadyState Duration="45" Power="0.39" Cadence="80"/>
        <SteadyState Duration="45" Power="0.47" Cadence="90"/>
        <SteadyState Duration="45" Power="0.55" Cadence="100"/>
        <SteadyState Duration="45" Power="0.63" Cadence="90"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="0.98" OffPower="0.63" Cadence="100" CadenceResting="80"/>
        <SteadyState Duration="90" Power="0.5" Slope="1"/>
        <IntervalsT Repeat="6" OnDuration="40" OffDuration="20" OnPower="1.21" OffPower="0.44" OnSlope="4" OffSlope="0" Cadence="90" CadenceResting="80"/>
        <SteadyState Duration="180" Power="0.40" Slope="1"/>
        <IntervalsT Repeat="6" OnDuration="40" OffDuration="20" OnPower="1.21" OffPower="0.44" OnSlope="4" OffSlope="0"/>
        <SteadyState Duration="180" Power="0.40"/>
        <Cooldown Duration="210" PowerLow="0.39" PowerHigh="0.32" />
    </workout>
</workout_file>
`,
`<workout_file>
    <author>Marinov</author>
    <name>Chili Pepper +1</name>
    <category>VO2 Max</category>
    <description>Short but tough, this is the hardest workout ever. It\'s gonna burn!</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="120" PowerLow="0.32" PowerHigh="0.39"/>
        <SteadyState Duration="60" Power="0.39"/>
        <SteadyState Duration="60" Power="0.47"/>
        <SteadyState Duration="60" Power="0.55"/>
        <SteadyState Duration="60" Power="0.63"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="0.98" OffPower="0.63"/>
        <SteadyState Duration="120" Power="0.5"/>
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <FreeRide Duration="300" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="40" Power="1.31"/>
        <FreeRide Duration="20" />
        <SteadyState Duration="300" Power="0.39"/>
        <Cooldown Duration="300" PowerLow="0.39" PowerHigh="0.32"/>
    </workout>
</workout_file>
`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Quiche</name>
    <category>HIIT</category>
    <description>This workout features three 6-minute intervals that train your body to better manage and tolerate lactate buildup. You'll begin 'at' your FTP, increase to Zone 5 intensity (over), then finish with a Zone 3 effort (under).</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="300" PowerLow="0.25" PowerHigh="0.966"/>
        <SteadyState Duration="120" Power="0.5"/>
        <SteadyState Duration="120" Power="0.901"/>
        <SteadyState Duration="120" Power="1.053"/>
        <SteadyState Duration="120" Power="0.763"/>
        <SteadyState Duration="120" Power="0.5"/>
        <SteadyState Duration="120" Power="0.901"/>
        <SteadyState Duration="120" Power="1.053"/>
        <SteadyState Duration="120" Power="0.763"/>
        <SteadyState Duration="120" Power="0.5"/>
        <SteadyState Duration="120" Power="0.901"/>
        <SteadyState Duration="120" Power="1.053"/>
        <SteadyState Duration="120" Power="0.763"/>
        <SteadyState Duration="120" Power="0.5"/>
        <Cooldown Duration="180" PowerLow="0.75" PowerHigh="0.25"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Quiche +1</name>
    <category>HIIT</category>
    <description>This workout features two sets with 5 intervals each that train your body to better manage and tolerate lactate buildup. You'll begin 'at' your FTP, increase to Zone 5 intensity (over), then finish with a Zone 3 effort (under).</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="300" PowerLow="0.25" PowerHigh="0.966"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="180" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <SteadyState Duration="45" Power="0.901"/>
        <SteadyState Duration="45" Power="1.053"/>
        <SteadyState Duration="45" Power="0.763"/>
        <SteadyState Duration="60" Power="0.5"/>
        <Cooldown Duration="270" PowerLow="0.75" PowerHigh="0.25"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Salad</name>
    <category>HIIT</category>
    <description>This workout uses pyramid-structured intervals that gradually build up to your FTP threshold. These efforts enhance your body's capacity to metabolize exercise byproducts—such as lactate and convert them into usable fuel for your cardiovascular system.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <SteadyState Duration="90" Power="0.604"/>
        <SteadyState Duration="90" Power="0.704"/>
        <SteadyState Duration="90" Power="0.814"/>
        <SteadyState Duration="90" Power="0.904"/>
        <SteadyState Duration="60" Power="0.504"/>
        <SteadyState Duration="45" Power="1.054"/>
        <SteadyState Duration="60" Power="0.604"/>
        <SteadyState Duration="45" Power="1.104"/>
        <SteadyState Duration="60" Power="0.554"/>
        <SteadyState Duration="45" Power="1.154"/>
        <SteadyState Duration="60" Power="0.504"/>
        <SteadyState Duration="120" Power="0.654"/>
        <SteadyState Duration="120" Power="0.814"/>
        <SteadyState Duration="120" Power="0.884"/>
        <SteadyState Duration="45" Power="1.004"/>
        <SteadyState Duration="90" Power="0.654"/>
        <SteadyState Duration="45" Power="1.004"/>
        <SteadyState Duration="120" Power="0.884"/>
        <SteadyState Duration="120" Power="0.814"/>
        <SteadyState Duration="120" Power="0.504"/>
        <SteadyState Duration="125" Power="0.814"/>
        <SteadyState Duration="120" Power="0.884"/>
        <SteadyState Duration="45" Power="1.004"/>
        <SteadyState Duration="90" Power="0.654"/>
        <SteadyState Duration="45" Power="1.004"/>
        <SteadyState Duration="120" Power="0.884"/>
        <SteadyState Duration="120" Power="0.814"/>
        <SteadyState Duration="120" Power="0.504"/>
        <Cooldown Duration="280" PowerLow="0.754" PowerHigh="0.504"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Pasta</name>
    <category>Threshold</category>
    <description>A classic 2 times 20 min at almost FTP. Make sure you had some pasta before this session. You will need it!</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="120" PowerLow="0.32" PowerHigh="0.39"/>
        <SteadyState Duration="60" Power="0.39"/>
        <SteadyState Duration="60" Power="0.47"/>
        <SteadyState Duration="60" Power="0.55"/>
        <SteadyState Duration="60" Power="0.63"/>
        <IntervalsT  Repeat="2" OnDuration="30" OffDuration="30" OnPower="1.06" OffPower="0.63"/>
        <SteadyState Duration="120" Power="0.5"/>
        <SteadyState Duration="1200" Power="0.98"/>
        <SteadyState Duration="600" Power="0.44"/>
        <SteadyState Duration="1200" Power="0.98"/>
        <SteadyState Duration="300" Power="0.44"/>
        <Cooldown Duration="300" PowerLow="0.44" PowerHigh="0.32"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Potato Chips +1</name>
    <category>Threshold</category>
    <description>5 by 5 min at 100% of FTP with 5 min recovery in-between. Perfect to get you accustomed to your first intensive sessions after a base block, or just that new FTP value.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <SteadyState Duration="300" Power="0.39"/>
        <SteadyState Duration="120" Power="0.60"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="0.98" OffPower="0.5"/>
        <SteadyState Duration="120" Power="0.56"/>
        <IntervalsT Repeat="5" OnDuration="300" OffDuration="300" OnPower="1" OffPower="0.5"/>
        <SteadyState Duration="300" Power="0.39"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Potato Chips</name>
    <category>Threshold</category>
    <description>3 by 3 min at 100% of FTP with 3 min recovery in-between. Perfect to get you accustomed to your first intensive sessions after a base block, or just that new FTP value.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <SteadyState Duration="300" Power="0.39"/>
        <SteadyState Duration="120" Power="0.60"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="0.98" OffPower="0.5"/>
        <SteadyState Duration="120" Power="0.56"/>
        <IntervalsT Repeat="3" OnDuration="180" OffDuration="180" OnPower="1" OffPower="0.5"/>
        <SteadyState Duration="300" Power="0.39"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Maple</name>
    <category>Sweet Spot</category>
    <description>4 times 10 min sweet spot intervals with 5 min recovery in-between and warm-up ramp.</description>
    <sportType>bike</sportType>
    <tags>
        <tag name="sweet"/>
        <tag name="spot"/>
    </tags>
    <workout>
        <Warmup Duration="300" PowerLow="0.32" PowerHigh="0.75"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="1.08" OffPower="0.44"/>
        <SteadyState Duration="180" Power="0.44"/>
        <IntervalsT Repeat="4" OnDuration="600" OffDuration="300" OnPower="0.92" OffPower="0.44"/>
        <Cooldown Duration="600" PowerLow="0.44" PowerHigh="0.32"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Honey</name>
    <category>Sweet Spot</category>
    <description>3 times 15 min sweet spot intervals with 5 min recovery in-between.</description>
    <sportType>bike</sportType>
    <workout>
        <Warmup Duration="300" PowerLow="0.32" PowerHigh="0.75"/>
        <IntervalsT Repeat="2" OnDuration="30" OffDuration="30" OnPower="1.08" OffPower="0.44"/>
        <SteadyState Duration="180" Power="0.44"/>
        <IntervalsT Repeat="3" OnDuration="900" OffDuration="300" OnPower="0.90" OffPower="0.44"/>
        <Cooldown Duration="600" PowerLow="0.44" PowerHigh="0.32"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Baguette</name>
    <category>Base</category>
    <description>The bread and butter of endurance training with efforts in Zone 1 and 2.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.32" PowerHigh="0.63"/>
        <SteadyState Duration="600" Power="0.63"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.63"/>
        <Cooldown Duration="600" PowerLow="0.63" PowerHigh="0.32"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Marinov</author>
    <name>Baguette +1</name>
    <category>Base</category>
    <description>The bread and butter of endurance training, with efforts in Zone 2.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <SteadyState Duration="600" Power="0.39"/>
        <SteadyState Duration="600" Power="0.63"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.67"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.71"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.67"/>
        <SteadyState Duration="300" Power="0.56"/>
        <SteadyState Duration="600" Power="0.63"/>
        <SteadyState Duration="600" Power="0.39"/>
    </workout>
</workout_file>`
,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Salmon</name>
    <category>Base</category>
    <subcategory></subcategory>
    <description>The fat max workout to push your aerobic base up.</description>
    <sporttype>bike</sporttype>
    <tags></tags>
    <workout>
        <SteadyState Duration="600" Power="0.43" />
        <SteadyState Duration="600" Power="0.51" />
        <SteadyState Duration="600" Power="0.56" />
        <SteadyState Duration="600" Power="0.6" />
        <SteadyState Duration="2400" Power="0.63" />
        <SteadyState Duration="600" Power="0.43" />
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Salmon +1</name>
    <category>Base</category>
    <subcategory></subcategory>
    <description>The fat max workout to push your aerobic base up.</description>
    <sporttype>bike</sporttype>
    <tags></tags>
    <workout>
        <SteadyState Duration="600" Power="0.43" />
        <SteadyState Duration="600" Power="0.51" />
        <SteadyState Duration="600" Power="0.56" />
        <SteadyState Duration="600" Power="0.6" />
        <SteadyState Duration="3600" Power="0.63" />
        <SteadyState Duration="600" Power="0.56" />
        <SteadyState Duration="600" Power="0.43" />
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Blackcurrant</name>
    <category>Recovery</category>
    <description>A recovery ride in zone 1 at 50% of FTP.</description>
    <sporttype>bike</sporttype>
    <tags></tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.30" PowerHigh="0.5"/>
        <SteadyState Duration="2400" Power="0.5"/>
        <Cooldown Duration="600" PowerLow="0.5" PowerHigh="0.30"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>5-1-5 Moxy Test</name>
    <category>Test</category>
    <subcategory>Moxy 515</subcategory>
    <description>This Assessment identifies an athlete's physiological limiters using muscle oxygen sensors through a series of 5 minute work intervals followed by 1 minute rests. It's important to not warm-up before the test. You should not cycle during the rest intervals, since they are meant to track SmO2 and THb recovery rate. You are meant to fail in any of the last 3 steps. Use the Moxy Academy course for guidence on how to analyze. Muscle Oxygen Zone Assessment: https://moxy-academy.teachable.com/courses/209052/lectures/3480785.
</description>
    <sporttype>bike</sporttype>
    <tags></tags>
    <workout>
        <SteadyState Duration="300" Power="0.44" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="0.44" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="0.66" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="0.66" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="0.88" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="0.88" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="1.1" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="1.1" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="1.32" />
        <SteadyState Duration="60" Power="0" />
        <SteadyState Duration="300" Power="1.32" />
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Ramp Test</name>
    <category>Test</category>
    <subcategory>Power Ramp</subcategory>
    <description>Ramp test proceeding in steps of 6% of previous FTP for 60 seconds. Do until exhaustion and take 75% of the power you did in the last interval you’ve reached. That's your new FTP.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <SteadyState Duration=" 300" Power="0.46" />
        <SteadyState Duration="60" Power="0.52" />
        <SteadyState Duration="60" Power="0.58" />
        <SteadyState Duration="60" Power="0.64" />
        <SteadyState Duration="60" Power="0.70" />
        <SteadyState Duration="60" Power="0.76" />
        <SteadyState Duration="60" Power="0.82" />
        <SteadyState Duration="60" Power="0.88" />
        <SteadyState Duration="60" Power="0.94" />
        <SteadyState Duration="60" Power="1.0" />
        <SteadyState Duration="60" Power="1.06" />
        <SteadyState Duration="60" Power="1.12" />
        <SteadyState Duration="60" Power="1.18" />
        <SteadyState Duration="60" Power="1.24" />
        <SteadyState Duration="60" Power="1.3" />
        <SteadyState Duration="60" Power="1.36" />
        <SteadyState Duration="60" Power="1.42" />
        <SteadyState Duration="60" Power="1.48" />
        <SteadyState Duration="60" Power="1.54" />
        <SteadyState Duration="60" Power="1.6" />
        <SteadyState Duration="60" Power="1.66" />
        <SteadyState Duration="60" Power="1.72" />
        <SteadyState Duration="60" Power="1.78" />
        <SteadyState Duration="60" Power="1.84" />
        <SteadyState Duration="60" Power="1.9" />
        <SteadyState Duration="60" Power="1.96" />
        <SteadyState Duration="60" Power="2.02" />
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>2x20 Threshold</name>
    <category>Threshold</category>
    <description>The classic FTP builder: two 20 minute blocks at 96% of FTP with 8 minutes easy between. Settle into a steady, controlled rhythm rather than starting hard.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <SteadyState Duration="1200" Power="0.96"/>
        <SteadyState Duration="480" Power="0.5"/>
        <SteadyState Duration="1200" Power="0.96"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Over-Unders</name>
    <category>Threshold</category>
    <description>Three sets alternating 2 minutes just above FTP (105%) with 2 minutes just below (88%). Teaches you to recover while still riding hard, like surges in a race. 6 minutes easy between sets.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="3" OnDuration="120" OffDuration="120" OnPower="1.05" OffPower="0.88"/>
        <SteadyState Duration="360" Power="0.5"/>
        <IntervalsT Repeat="3" OnDuration="120" OffDuration="120" OnPower="1.05" OffPower="0.88"/>
        <SteadyState Duration="360" Power="0.5"/>
        <IntervalsT Repeat="3" OnDuration="120" OffDuration="120" OnPower="1.05" OffPower="0.88"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Sweet Spot 3x15</name>
    <category>Sweet Spot</category>
    <description>Three 15 minute blocks at 90% of FTP with 5 minutes easy between. A lot of aerobic work for moderate fatigue; a staple for time-crunched athletes.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <SteadyState Duration="900" Power="0.9"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="900" Power="0.9"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="900" Power="0.9"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Tempo 2x30</name>
    <category>Tempo</category>
    <description>Two 30 minute blocks at 82% of FTP with 10 minutes easy between. Builds fatigue resistance for long rides and events. Comfortably hard: you can still speak in short sentences.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <SteadyState Duration="1800" Power="0.82"/>
        <SteadyState Duration="600" Power="0.55"/>
        <SteadyState Duration="1800" Power="0.82"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>VO2 Max 5x5</name>
    <category>VO2 Max</category>
    <description>Five 5 minute efforts at 112% of FTP with 5 minutes easy between. Raises your aerobic ceiling. Pace the first rep so you can match it on the last.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <SteadyState Duration="300" Power="1.12"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="300" Power="1.12"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="300" Power="1.12"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="300" Power="1.12"/>
        <SteadyState Duration="300" Power="0.5"/>
        <SteadyState Duration="300" Power="1.12"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Seiler 4x8</name>
    <category>VO2 Max</category>
    <description>Four 8 minute efforts at 105% of FTP with 4 minutes easy between, based on research by Stephen Seiler showing longer high-intensity intervals are very effective. Hard but sustainable for all four reps.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <SteadyState Duration="480" Power="1.05"/>
        <SteadyState Duration="240" Power="0.5"/>
        <SteadyState Duration="480" Power="1.05"/>
        <SteadyState Duration="240" Power="0.5"/>
        <SteadyState Duration="480" Power="1.05"/>
        <SteadyState Duration="240" Power="0.5"/>
        <SteadyState Duration="480" Power="1.05"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Billat 30/30</name>
    <category>VO2 Max</category>
    <description>Three sets of 10 x 30 seconds at 130% of FTP with 30 seconds easy. Short on/off intervals, after Veronique Billat, keep oxygen uptake high for a long time. 5 minutes easy between sets.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.3" OffPower="0.5"/>
        <SteadyState Duration="300" Power="0.5"/>
        <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.3" OffPower="0.5"/>
        <SteadyState Duration="300" Power="0.5"/>
        <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.3" OffPower="0.5"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Ronnestad 30/15</name>
    <category>VO2 Max</category>
    <description>Three sets of 13 x 30 seconds at 125% of FTP with 15 seconds easy, based on research by Bent Ronnestad. The short recoveries make this one of the most demanding VO2 max sessions. 3 minutes easy between sets.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="13" OnDuration="30" OffDuration="15" OnPower="1.25" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.5"/>
        <IntervalsT Repeat="13" OnDuration="30" OffDuration="15" OnPower="1.25" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.5"/>
        <IntervalsT Repeat="13" OnDuration="30" OffDuration="15" OnPower="1.25" OffPower="0.5"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Tabata</name>
    <category>HIIT</category>
    <description>Two sets of 8 x 20 seconds very hard (170% of FTP) with 10 seconds easy. Short and brutal anaerobic work; 5 minutes easy between sets. Only for well-rested legs.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="8" OnDuration="20" OffDuration="10" OnPower="1.7" OffPower="0.45"/>
        <SteadyState Duration="300" Power="0.5"/>
        <IntervalsT Repeat="8" OnDuration="20" OffDuration="10" OnPower="1.7" OffPower="0.45"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Sprints 8x12s</name>
    <category>Sprint</category>
    <description>Eight all-out 12 second sprints with almost 5 minutes easy between. The sprints are free-ride (no power target): shift up, stand and go full gas. Full recovery keeps every sprint at top quality.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <SteadyState Duration="288" Power="0.5"/>
        <FreeRide Duration="12"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Cadence Drills</name>
    <category>Technique</category>
    <description>Five 4 minute blocks at 80% of FTP alternating 1 minute low cadence (60 rpm) and 1 minute high cadence (105 rpm), 3 minutes easy between. Improves pedalling efficiency and strength on the bike.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="0.8" OffPower="0.8" Cadence="60" CadenceResting="105"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="0.8" OffPower="0.8" Cadence="60" CadenceResting="105"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="0.8" OffPower="0.8" Cadence="60" CadenceResting="105"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="0.8" OffPower="0.8" Cadence="60" CadenceResting="105"/>
        <SteadyState Duration="180" Power="0.55"/>
        <IntervalsT Repeat="2" OnDuration="60" OffDuration="60" OnPower="0.8" OffPower="0.8" Cadence="60" CadenceResting="105"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 90</name>
    <category>Base</category>
    <description>90 minutes of steady endurance riding at 65-70% of FTP with a short cadence lift every 15 minutes. The foundation of every training plan: easy enough to chat, long enough to build aerobic fitness.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="300" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="840" Power="0.67"/>
        <SteadyState Duration="60" Power="0.7" Cadence="100"/>
        <SteadyState Duration="840" Power="0.67"/>
        <SteadyState Duration="60" Power="0.7" Cadence="100"/>
        <SteadyState Duration="840" Power="0.67"/>
        <SteadyState Duration="60" Power="0.7" Cadence="100"/>
        <SteadyState Duration="840" Power="0.67"/>
        <SteadyState Duration="60" Power="0.7" Cadence="100"/>
        <SteadyState Duration="1200" Power="0.67"/>
        <Cooldown Duration="300" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Openers</name>
    <category>Race Prep</category>
    <description>A short session for the day before an event: easy riding with three 1 minute efforts at 110% of FTP and three short free-ride sprints. Wakes up the legs without adding fatigue.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="60" OffDuration="180" OnPower="1.1" OffPower="0.55"/>
        <SteadyState Duration="180" Power="0.6"/>
        <FreeRide Duration="10"/>
        <SteadyState Duration="170" Power="0.5"/>
        <FreeRide Duration="10"/>
        <SteadyState Duration="170" Power="0.5"/>
        <FreeRide Duration="10"/>
        <SteadyState Duration="300" Power="0.55"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>20 Minute FTP Test</name>
    <category>Test</category>
    <description>The classic field test: warm up, a 5 minute hard effort to clear fresh legs, 10 minutes easy, then 20 minutes as hard as you can sustain. The 20 minute block is free-ride, so pace it yourself. FTP is about 95% of your 20 minute average power.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75"/>
        <SteadyState Duration="180" Power="0.6"/>
        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.5"/>
        <SteadyState Duration="180" Power="0.55"/>
        <SteadyState Duration="300" Power="1.05"/>
        <SteadyState Duration="600" Power="0.5"/>
        <FreeRide Duration="1200"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 2h30</name>
    <category>Base</category>
    <description>A steady 2 hour 30 minute aerobic ride: settle into an easy endurance pace, build gently through the middle, and finish with a short controlled lift. Keep it conversational and fuel regularly.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="2400" Power="0.65"/>
        <SteadyState Duration="2400" Power="0.67"/>
        <SteadyState Duration="2400" Power="0.68"/>
        <SteadyState Duration="600" Power="0.7"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 3h</name>
    <category>Base</category>
    <description>A three-hour aerobic foundation ride with long, even endurance blocks and a gentle progression near the end. Stay relaxed, keep the effort conversational, and plan food and fluids before you start.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="3600" Power="0.65"/>
        <SteadyState Duration="3600" Power="0.67"/>
        <SteadyState Duration="1800" Power="0.68"/>
        <SteadyState Duration="600" Power="0.7"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 3h30 Progressive</name>
    <category>Base</category>
    <description>A 3 hour 30 minute endurance ride that gradually builds from easy aerobic riding to a steady finish. Keep every block controlled rather than turning the progression into a threshold effort; fuel regularly throughout.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="900" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="3600" Power="0.64"/>
        <SteadyState Duration="3600" Power="0.66"/>
        <SteadyState Duration="2400" Power="0.68"/>
        <SteadyState Duration="1200" Power="0.7"/>
        <Cooldown Duration="900" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 4h</name>
    <category>Base</category>
    <description>A four-hour steady endurance ride for experienced athletes building long-ride durability. Keep the effort easy and consistent, take advantage of the easier mid-ride block, and fuel and hydrate regularly.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="900" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="3600" Power="0.65"/>
        <SteadyState Duration="3600" Power="0.66"/>
        <SteadyState Duration="3600" Power="0.65"/>
        <SteadyState Duration="1800" Power="0.67"/>
        <Cooldown Duration="900" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 2h Steady</name>
    <category>Base</category>
    <description>A two-hour aerobic ride with two long, conversational endurance blocks. Keep the effort controlled and fuel and hydrate regularly.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="3000" Power="0.65"/>
        <SteadyState Duration="3000" Power="0.68"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 2h45 Progressive</name>
    <category>Base</category>
    <description>A progressive long aerobic ride, moving from easy endurance to a steady but still conversational finish. Fuel and hydrate regularly; do not turn the final block into a threshold effort.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="900" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="4200" Power="0.64"/>
        <SteadyState Duration="3600" Power="0.67"/>
        <SteadyState Duration="600" Power="0.7"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Endurance 3h15 Steady</name>
    <category>Base</category>
    <description>A long, steady aerobic ride for athletes who already tolerate this duration. Keep the work easy and even, and plan regular food and fluids before starting.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="900" PowerLow="0.45" PowerHigh="0.65"/>
        <SteadyState Duration="4800" Power="0.64"/>
        <SteadyState Duration="4200" Power="0.66"/>
        <SteadyState Duration="1200" Power="0.68"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.45"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Tempo 2x20</name>
    <category>Base</category>
    <description>Two controlled 20-minute tempo blocks at 78-80% of FTP with five minutes easy between. Keep the effort below threshold and conversational in short sentences.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.45" PowerHigh="0.7"/>
        <IntervalsT Repeat="2" OnDuration="1200" OffDuration="300" OnPower="0.78" OffPower="0.55"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Sweet Spot 4x8</name>
    <category>Sweet Spot</category>
    <description>Four eight-minute sweet-spot efforts near 90% of FTP with four minutes easy between. A shorter-step progression from longer sweet-spot blocks; keep every effort controlled.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.4" PowerHigh="0.72"/>
        <IntervalsT Repeat="4" OnDuration="480" OffDuration="240" OnPower="0.9" OffPower="0.5"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Threshold 3x8</name>
    <category>Threshold</category>
    <description>Three controlled eight-minute threshold efforts at 98% of FTP with four minutes easy between. The Coach may reduce the repetitions to meet the hard-time limit. Keep the effort even; stop or reduce it if the target is no longer sustainable.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.4" PowerHigh="0.75"/>
        <IntervalsT Repeat="3" OnDuration="480" OffDuration="240" OnPower="0.98" OffPower="0.5"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>VO2 4x4</name>
    <category>VO2 Max</category>
    <description>Four four-minute high-aerobic efforts, starting around 112% of FTP, with four minutes easy between. This is a demanding session: pace evenly and use only when recovered.</description>
    <sportType>bike</sportType>
    <tags>
    </tags>
    <workout>
        <Warmup Duration="600" PowerLow="0.4" PowerHigh="0.75"/>
        <IntervalsT Repeat="4" OnDuration="240" OffDuration="240" OnPower="1.12" OffPower="0.5"/>
        <Cooldown Duration="600" PowerLow="0.6" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Cadence Foundations 30</name>
    <category>Technique</category>
    <description>Practice smooth pedalling with four one-minute lifts to 95 rpm at easy power, each followed by two minutes at 80 rpm. Stay seated and relaxed; return to a comfortable cadence if bouncing or uncomfortable. Stop if you feel pain.</description>
    <sportType>bike</sportType>
    <workout>
        <Warmup Duration="360" PowerLow="0.4" PowerHigh="0.6"/>
        <IntervalsT Repeat="4" OnDuration="60" OffDuration="120" OnPower="0.6" OffPower="0.55" Cadence="95" CadenceResting="80"/>
        <SteadyState Duration="420" Power="0.6"/>
        <Cooldown Duration="300" PowerLow="0.55" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Cadence Control 40</name>
    <category>Technique</category>
    <description>Five two-minute controlled spins at 95 rpm alternate with two minutes at 80 rpm, surrounded by easy endurance riding. Stay seated, smooth and relaxed; use a comfortable cadence if needed. Stop if you feel pain.</description>
    <sportType>bike</sportType>
    <workout>
        <Warmup Duration="480" PowerLow="0.4" PowerHigh="0.6"/>
        <IntervalsT Repeat="5" OnDuration="120" OffDuration="120" OnPower="0.6" OffPower="0.55" Cadence="95" CadenceResting="80"/>
        <SteadyState Duration="420" Power="0.6"/>
        <Cooldown Duration="300" PowerLow="0.55" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>
    <author>Too Many Watts</author>
    <name>Cadence Endurance 50</name>
    <category>Technique</category>
    <description>Six easy two-minute spins at 100 rpm with two minutes at 85 rpm, followed by steady endurance riding. Keep your upper body quiet; use a comfortable cadence if you bounce or feel discomfort. Stop if you feel pain.</description>
    <sportType>bike</sportType>
    <workout>
        <Warmup Duration="600" PowerLow="0.4" PowerHigh="0.6"/>
        <IntervalsT Repeat="6" OnDuration="120" OffDuration="120" OnPower="0.6" OffPower="0.55" Cadence="100" CadenceResting="85"/>
        <SteadyState Duration="600" Power="0.65"/>
        <Cooldown Duration="360" PowerLow="0.55" PowerHigh="0.4"/>
    </workout>
</workout_file>`,
`<workout_file>\n    <author>Philipp - SYSTM Style (phisad/structured-cycling-workouts, MIT)</author>\n    <name>MAP Pyramid 30min</name>\n    <category>VO2 Max</category>\n    <description>Pyramid - 2-3-4-3-2min at 115% FTP (MAP) | Focus: VO2max Endurance</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="360" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="120" Power="1.15" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="240" Power="1.15" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="120" Power="1.15" pace="0"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp - SYSTM Style (phisad/structured-cycling-workouts, MIT)</author>\n    <name>MAP Micro-Bursts 35min</name>\n    <category>VO2 Max</category>\n    <description>3 sets: 6x30sec@120% / 30sec@60% (on/off) | Focus: VO2max Repeatability</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="420" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <SteadyState Duration="30" Power="1.2" pace="0"/>
        <SteadyState Duration="30" Power="0.6" pace="0"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp - SYSTM Style (phisad/structured-cycling-workouts, MIT)</author>\n    <name>FTP Over-Under 35min</name>\n    <category>Threshold</category>\n    <description>4x5min over/under - 2min@90%, 2min@105%, 1min@90% | Focus: Threshold Variability</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="420" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="120" Power="0.9" pace="0"/>
        <SteadyState Duration="120" Power="1.05" pace="0"/>
        <SteadyState Duration="60" Power="0.9" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="120" Power="0.9" pace="0"/>
        <SteadyState Duration="120" Power="1.05" pace="0"/>
        <SteadyState Duration="60" Power="0.9" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="120" Power="0.9" pace="0"/>
        <SteadyState Duration="120" Power="1.05" pace="0"/>
        <SteadyState Duration="60" Power="0.9" pace="0"/>
        <SteadyState Duration="90" Power="0.55" pace="0"/>
        <SteadyState Duration="120" Power="0.9" pace="0"/>
        <SteadyState Duration="120" Power="1.05" pace="0"/>
        <SteadyState Duration="60" Power="0.9" pace="0"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp - SYSTM Style (phisad/structured-cycling-workouts, MIT)</author>\n    <name>AC Tabata 30min</name>\n    <category>HIIT</category>\n    <description>4 sets: 4x20sec@150% / 10sec recovery | Focus: High Anaerobic</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="480" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <SteadyState Duration="20" Power="1.5" pace="0"/>
        <SteadyState Duration="10" Power="0.5" pace="0"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp - SYSTM Style (phisad/structured-cycling-workouts, MIT)</author>\n    <name>NM Sprint Drills 20min</name>\n    <category>Sprint</category>\n    <description>8x10sec max sprints - neuromuscular development | Focus: Sprint Power</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="480" PowerLow="0.5" PowerHigh="0.7" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <SteadyState Duration="110" Power="0.55" pace="0"/>
        <SteadyState Duration="10" Power="3.0" pace="0"/>
        <Cooldown Duration="300" PowerLow="0.7" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp (phisad/structured-cycling-workouts, MIT)</author>\n    <name>VO2max 35min</name>\n    <category>VO2 Max</category>\n    <description>5x3min at 115% FTP with 2min recovery</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="360" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="180" Power="1.15" pace="0"/>
        <Cooldown Duration="360" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp (phisad/structured-cycling-workouts, MIT)</author>\n    <name>Sweet Spot 35min</name>\n    <category>Sweet Spot</category>\n    <description>3x9min at 88% FTP with 2min recovery</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="240" PowerLow="0.5" PowerHigh="0.7" pace="0"/>
        <SteadyState Duration="540" Power="0.88" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="540" Power="0.88" pace="0"/>
        <SteadyState Duration="120" Power="0.55" pace="0"/>
        <SteadyState Duration="540" Power="0.88" pace="0"/>
        <Cooldown Duration="240" PowerLow="0.7" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Philipp (phisad/structured-cycling-workouts, MIT)</author>\n    <name>Threshold 30min</name>\n    <category>Threshold</category>\n    <description>2x10min at 95% FTP with 3min recovery</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="360" PowerLow="0.5" PowerHigh="0.75" pace="0"/>
        <SteadyState Duration="600" Power="0.95" pace="0"/>
        <SteadyState Duration="180" Power="0.55" pace="0"/>
        <SteadyState Duration="600" Power="0.95" pace="0"/>
        <Cooldown Duration="360" PowerLow="0.75" PowerHigh="0.5" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Robin Ingelbrecht (robiningelbrecht/zwift-workouts, MIT)</author>\n    <name>30/30 VO2 Max</name>\n    <category>VO2 Max</category>\n    <description>Classic 30/30 VO2 max workout. Short, punchy efforts.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.6" PowerHigh="0.8" pace="0"/>
    <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.2" OffPower="0.6" pace="0"/>
    <SteadyState Duration="360" Power="0.6" pace="0"/>
    <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.2" OffPower="0.6" pace="0"/>
    <SteadyState Duration="360" Power="0.6" pace="0"/>
    <IntervalsT Repeat="10" OnDuration="30" OffDuration="30" OnPower="1.2" OffPower="0.6" pace="0"/>
    <SteadyState Duration="600" Power="0.6" pace="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Robin Ingelbrecht (robiningelbrecht/zwift-workouts, MIT)</author>\n    <name>Over Unders (1m/1m)</name>\n    <category>Threshold</category>\n    <description>Alternating one minute just under and one minute just over threshold without rest. Lactate clearance session; at most one per week, never the day before a VO2 max session.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<!-- Warmup -->
        <Warmup Duration="600" PowerLow="0.60" PowerHigh="0.85"/>
        <SteadyState Duration="90" Power="0.50"/>

        <!-- Set 1 -->
        <IntervalsT
            Repeat="6"
            OnDuration="60"
            OffDuration="60"
            OnPower="1.10"
            OffPower="0.88"
            pace="0"/>

        <!-- Recovery between sets -->
        <SteadyState Duration="600" Power="0.5"/>

        <!-- Set 2 -->
        <IntervalsT
            Repeat="6"
            OnDuration="60"
            OffDuration="60"
            OnPower="1.10"
            OffPower="0.88"
            pace="0"/>

        <!-- Cooldown -->
        <SteadyState Duration="600" Power="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Hunter Allen (michaelahlers/michaelahlers-zwift-workouts, MIT)</author>\n    <name>FTP Test (20&apos;, Allen)</name>\n    <category>Test</category>\n    <description>Hunter Allen 20-minute FTP test: warm up, then 20 minutes all out. FTP is 95% of the average power of the 20-minute effort.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<FreeRide Duration="1200" FlatRoad="0"/>
        <SteadyState Duration="60" Power="0.65">
            <textevent timeoffset="0" message="110 RPM"/>
        </SteadyState>
        <FreeRide Duration="60" FlatRoad="0"/>
        <SteadyState Duration="60" Power="0.80">
            <textevent timeoffset="0" message="110 RPM"/>
        </SteadyState>
        <FreeRide Duration="60" FlatRoad="0"/>
        <SteadyState Duration="60" Power="0.95">
            <textevent timeoffset="0" message="110 RPM"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.1"/>
        <SteadyState Duration="600" Power="0.65"/>
        <SteadyState Duration="1200" Power="1.0">
            <textevent timeoffset="0" message="20-minute time trial"/>
            <textevent timeoffset="300" message="05:00"/>
            <textevent timeoffset="600" message="10:00"/>
            <textevent timeoffset="900" message="15:00"/>
            <textevent timeoffset="1020" message="17:00"/>
            <textevent timeoffset="1080" message="18:00"/>
            <textevent timeoffset="1140" message="19:00"/>
            <textevent timeoffset="1170" message="19:30"/>
        </SteadyState>
        <SteadyState Duration="600" Power="0.65"/>
        <FreeRide Duration="900" FlatRoad="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Michael Ahlers (michaelahlers/michaelahlers-zwift-workouts, MIT)</author>\n    <name>2 x 20' @ Z4 (100%)</name>\n    <category>Threshold</category>\n    <description>Two 20-minute blocks at 100% of FTP (zone 4) with a recovery between. Classic threshold endurance session.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="0.65"/>
        <SteadyState Duration="300" Power="0.80"/>
        <SteadyState Duration="300" Power="0.95"/>
        <FreeRide Duration="180" FlatRoad="0"/>
        <SteadyState Duration="60" Power="1.10"/>
        <FreeRide Duration="60" FlatRoad="0"/>
        <SteadyState Duration="1200" Power="1.0">
            <textevent timeoffset="0" message="20-minute time trial"/>
            <textevent timeoffset="300" message="05:00"/>
            <textevent timeoffset="600" message="10:00"/>
            <textevent timeoffset="900" message="15:00"/>
            <textevent timeoffset="1020" message="17:00"/>
            <textevent timeoffset="1080" message="18:00"/>
            <textevent timeoffset="1140" message="19:00"/>
            <textevent timeoffset="1170" message="19:30"/>
        </SteadyState>
        <FreeRide Duration="480" FlatRoad="0"/>
        <SteadyState Duration="60" Power="1.10"/>
        <FreeRide Duration="60" FlatRoad="0"/>
        <SteadyState Duration="1200" Power="1.0">
            <textevent timeoffset="0" message="20-minute time trial"/>
            <textevent timeoffset="300" message="05:00"/>
            <textevent timeoffset="600" message="10:00"/>
            <textevent timeoffset="900" message="15:00"/>
            <textevent timeoffset="1020" message="17:00"/>
            <textevent timeoffset="1080" message="18:00"/>
            <textevent timeoffset="1140" message="19:00"/>
            <textevent timeoffset="1170" message="19:30"/>
        </SteadyState>
        <FreeRide Duration="600" FlatRoad="0"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Michael Ahlers (michaelahlers/michaelahlers-zwift-workouts, MIT)</author>\n    <name>6 x 5' @ Z5 (110%)</name>\n    <category>VO2 Max</category>\n    <description>Six 5-minute intervals at 110% of FTP (zone 5) with short recoveries. VO2 max session.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="0.65"/>
        <SteadyState Duration="300" Power="0.80"/>
        <SteadyState Duration="300" Power="0.95"/>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 1 / 6"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 2 / 6"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 3 / 6"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 4 / 6"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 5 / 6"/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="0"/>
        <SteadyState Duration="300" Power="1.10">
            <textevent timeoffset="0" message="Z5 6 / 6"/>
        </SteadyState>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>FTP Test 20 min</name>\n    <category>Test</category>\n    <description>PICK THIS WHEN: Every 6-8 weeks, or when sessions at your level feel too easy. Fresh legs, well fuelled. DAY TYPE: Special. Tests &amp; Openers. FTP Test 20 min. Structure: 10 min warm-up, 3 x (1 min @ 110% / 1 min @ 55%), 5 min @ 60%, 5 min free ride (all-out), 10 min @ 55%, 20 min free ride (all-out), 4 min cool-down. Coach notes: Classic 20-minute FTP test with a 5-minute all-out effort before it. FTP = 95% of the 20-min average. Update your FTP in the app afterwards; the whole library is scaled from it. Duration: 60 min. Estimated TSS: 69 (tests depend on your effort).</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75">
            <textevent timeoffset="0" message="FTP test. Warm up properly - today decides the next weeks of training."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <IntervalsT Repeat="3" OnDuration="60" OffDuration="60" OnPower="1.10" OffPower="0.55">
            <textevent timeoffset="0" message="1 min at 110% - wake the legs up."/>
            <textevent timeoffset="60" message="Easy minute."/>
        </IntervalsT>
        <SteadyState Duration="300" Power="0.60">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <FreeRide Duration="300" FlatRoad="1">
            <textevent timeoffset="0" message="5 min ALL-OUT. Start hard, hold on. This clears the anaerobic contribution before the 20-minute test."/>
            <textevent timeoffset="240" message="Last minute - everything."/>
        </FreeRide>
        <SteadyState Duration="600" Power="0.55">
            <textevent timeoffset="0" message="10 min easy. Recover fully, drink, and settle before the test."/>
        </SteadyState>
        <FreeRide Duration="1200" FlatRoad="1">
            <textevent timeoffset="0" message="20-MINUTE TEST. Start at what you think you can hold for 20 min, not a sprint."/>
            <textevent timeoffset="300" message="5 min in. If this already hurts a lot, back off 5 W."/>
            <textevent timeoffset="600" message="Halfway. Hold steady or build slightly."/>
            <textevent timeoffset="900" message="5 min to go. Start lifting."/>
            <textevent timeoffset="1080" message="Last 2 minutes - empty it."/>
        </FreeRide>
        <Cooldown Duration="240" PowerLow="0.55" PowerHigh="0.40">
            <textevent timeoffset="0" message="Done. Your new FTP = 95% of the 20-min average power. Update it in Zwift."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Endurance L02 - Easy Z2 45 min @ 58%</name>\n    <category>Base</category>\n    <description>PICK THIS WHEN: Recovery day: the day after a hard session, or when tired. Should feel almost too easy. DAY TYPE: Easy. Endurance - level 2 of 10. Easy Z2 45 min @ 58%. Structure: 10 min warm-up, 45 min @ 58%, 5 min cool-down. Coach notes: Low Zone 2 all the way. Conversational pace, no surges. Estimated TSS: 31.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.40" PowerHigh="0.55">
            <textevent timeoffset="0" message="Endurance ride. Warm up easy and settle into a relaxed rhythm."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="2700" Power="0.58">
            <textevent timeoffset="0" message="45 min at 58% - steady Zone 2. Conversational pace."/>
            <textevent timeoffset="1350" message="Halfway. Check your position: relaxed shoulders, light grip."/>
            <textevent timeoffset="2400" message="Last 5 minutes. Keep the pressure even."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.55" PowerHigh="0.40">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Endurance L05 - Z2 2x20 @ 70%</name>\n    <category>Base</category>\n    <description>PICK THIS WHEN: Standard easy day. The bulk of your endurance riding should be here. DAY TYPE: Easy. Endurance - level 5 of 10. Z2 2x20 @ 70%. Structure: 10 min warm-up, 20 min @ 70%, 5 min @ 58%, 20 min @ 70%, 5 min cool-down. Coach notes: Two structured Zone 2 blocks. Hold the power line flat on the second one. Estimated TSS: 42.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.60">
            <textevent timeoffset="0" message="Endurance ride. Warm up easy and settle into a relaxed rhythm."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="1200" Power="0.70">
            <textevent timeoffset="0" message="20 min at 70% - steady Zone 2. Conversational pace."/>
            <textevent timeoffset="600" message="Halfway. Check your position: relaxed shoulders, light grip."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.58">
            <textevent timeoffset="0" message="5 min at 58% - steady Zone 2. Conversational pace."/>
        </SteadyState>
        <SteadyState Duration="1200" Power="0.70">
            <textevent timeoffset="0" message="20 min at 70% - steady Zone 2. Conversational pace."/>
            <textevent timeoffset="600" message="Halfway. Check your position: relaxed shoulders, light grip."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.58" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Endurance L09 - Negative Split 72 to 80%</name>\n    <category>Base</category>\n    <description>PICK THIS WHEN: Tempo-flavoured endurance: counts as a MEDIUM day, not an easy one. Do not place it the day before a hard session. Variable pacing keeps a long ride interesting. DAY TYPE: Easy. Endurance - level 9 of 10. Negative Split 72 to 80%. Structure: 10 min warm-up, 20 min @ 72%, 25 min @ 80%, 5 min cool-down. Coach notes: Zone 2 then low tempo. The second half should feel like a deliberate step up. Estimated TSS: 51.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.60">
            <textevent timeoffset="0" message="Endurance ride. Warm up easy and settle into a relaxed rhythm."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="1200" Power="0.72">
            <textevent timeoffset="0" message="20 min at 72% - steady Zone 2. Conversational pace."/>
            <textevent timeoffset="600" message="Halfway. Check your position: relaxed shoulders, light grip."/>
        </SteadyState>
        <SteadyState Duration="1500" Power="0.80">
            <textevent timeoffset="0" message="Tempo: 25 min at 80%. Controlled, rhythmic, not hard."/>
            <textevent timeoffset="750" message="Halfway through this tempo block."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.58" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Sweet Spot L03 - 2x15 @ 88%</name>\n    <category>Sweet Spot</category>\n    <description>PICK THIS WHEN: First weeks of a base phase, after a break, or as a lighter sweet spot week. Long blocks: closest to a steady climb or time-trial feel. DAY TYPE: Medium. Sweet Spot - level 3 of 10. 2x15 @ 88%. Structure: 10 min warm-up, 15 min @ 88%, 5 min @ 55%, 15 min @ 88%, 10 min @ 60%, 5 min cool-down. Coach notes: Two 15-minute blocks. Break each one into three 5-minute chunks in your head. Estimated TSS: 56.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75">
            <textevent timeoffset="0" message="Sweet spot session. Build the warm-up gradually."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="900" Power="0.88">
            <textevent timeoffset="0" message="15 min at 88% - sweet spot, comfortably hard."/>
            <textevent timeoffset="450" message="Halfway. Relax the hands and shoulders."/>
            <textevent timeoffset="840" message="Last minute - stay composed."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.55">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="900" Power="0.88">
            <textevent timeoffset="0" message="15 min at 88% - sweet spot, comfortably hard."/>
            <textevent timeoffset="450" message="Halfway. Relax the hands and shoulders."/>
            <textevent timeoffset="840" message="Last minute - stay composed."/>
        </SteadyState>
        <SteadyState Duration="600" Power="0.60">
            <textevent timeoffset="0" message="Main set done. 10 min of easy Zone 2 to finish."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Sweet Spot L06 - 2x18 @ 90%</name>\n    <category>Sweet Spot</category>\n    <description>PICK THIS WHEN: Your weekly sweet spot session during base and build. Repeat a level 1-2 weeks before moving up. Long blocks: closest to a steady climb or time-trial feel. DAY TYPE: Medium. Sweet Spot - level 6 of 10. 2x18 @ 90%. Structure: 10 min warm-up, 18 min @ 90%, 5 min @ 55%, 18 min @ 90%, 4 min @ 60%, 5 min cool-down. Coach notes: Two long blocks at 90%. Comfortably hard: you can speak a short sentence but would rather not. Estimated TSS: 62.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75">
            <textevent timeoffset="0" message="Sweet spot session. Build the warm-up gradually."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="1080" Power="0.90">
            <textevent timeoffset="0" message="18 min at 90% - sweet spot, comfortably hard."/>
            <textevent timeoffset="540" message="Halfway. Relax the hands and shoulders."/>
            <textevent timeoffset="1020" message="Last minute - stay composed."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.55">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="1080" Power="0.90">
            <textevent timeoffset="0" message="18 min at 90% - sweet spot, comfortably hard."/>
            <textevent timeoffset="540" message="Halfway. Relax the hands and shoulders."/>
            <textevent timeoffset="1020" message="Last minute - stay composed."/>
        </SteadyState>
        <SteadyState Duration="240" Power="0.60">
            <textevent timeoffset="0" message="Main set done. 4 min of easy Zone 2 to finish."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Threshold L04 - 3x8 @ 98%</name>\n    <category>Threshold</category>\n    <description>PICK THIS WHEN: Your hard session of the week in a build phase. Needs fresh legs and a proper meal beforehand. DAY TYPE: HARD. Threshold - level 4 of 10. 3x8 @ 98%. Structure: 10 min warm-up, 3 x (8 min @ 98% / 4 min @ 55%), 9 min @ 60%, 5 min cool-down. Coach notes: Three blocks very close to FTP. The first 3 minutes should feel too easy. Estimated TSS: 59.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.80">
            <textevent timeoffset="0" message="Threshold session. Warm up properly - the main set starts hard."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <IntervalsT Repeat="3" OnDuration="480" OffDuration="240" OnPower="0.98" OffPower="0.55">
            <textevent timeoffset="0" message="8 min at 98%. Pace it like a time trial."/>
            <textevent timeoffset="240" message="Halfway. Breathe deep, relax the shoulders."/>
            <textevent timeoffset="420" message="Last minute - hold the number."/>
            <textevent timeoffset="480" message="Recover - easy spin."/>
        </IntervalsT>
        <SteadyState Duration="540" Power="0.60">
            <textevent timeoffset="0" message="Main set done. 9 min of easy Zone 2 to finish."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Threshold L09 - 2x20 @ 97%</name>\n    <category>Threshold</category>\n    <description>PICK THIS WHEN: Peak threshold sessions: the classic 2x20 and beyond. Only when fresh; one per week, and follow it with an easy day. Long blocks: time-trial pacing practice. DAY TYPE: HARD. Threshold - level 9 of 10. 2x20 @ 97%. Structure: 10 min warm-up, 20 min @ 97%, 5 min @ 55%, 20 min @ 97%, 5 min cool-down. Coach notes: The classic 2x20 just under threshold. Patience in the first 10 minutes. Estimated TSS: 74.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.80">
            <textevent timeoffset="0" message="Threshold session. Warm up properly - the main set starts hard."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="1200" Power="0.97">
            <textevent timeoffset="0" message="20 min at 97% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="600" message="Halfway. Stay smooth."/>
            <textevent timeoffset="1140" message="Last minute - hold the number."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.55">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="1200" Power="0.97">
            <textevent timeoffset="0" message="20 min at 97% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="600" message="Halfway. Stay smooth."/>
            <textevent timeoffset="1140" message="Last minute - hold the number."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Threshold L10 - 2x20 @ 100%</name>\n    <category>Threshold</category>\n    <description>PICK THIS WHEN: Peak threshold sessions: the classic 2x20 and beyond. Only when fresh; one per week, and follow it with an easy day. Long blocks: time-trial pacing practice. DAY TYPE: HARD. Threshold - level 10 of 10. 2x20 @ 100%. Structure: 10 min warm-up, 20 min @ 100%, 5 min @ 55%, 20 min @ 100%, 5 min cool-down. Coach notes: The reference threshold workout: 40 minutes at FTP. Only when fresh. Estimated TSS: 78.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.80">
            <textevent timeoffset="0" message="Threshold session. Warm up properly - the main set starts hard."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="1200" Power="1.00">
            <textevent timeoffset="0" message="20 min at 100% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="600" message="Halfway. Stay smooth."/>
            <textevent timeoffset="1140" message="Last minute - hold the number."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.55">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="1200" Power="1.00">
            <textevent timeoffset="0" message="20 min at 100% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="600" message="Halfway. Stay smooth."/>
            <textevent timeoffset="1140" message="Last minute - hold the number."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>VO2max L07 - 5x4 @ 115%</name>\n    <category>VO2 Max</category>\n    <description>PICK THIS WHEN: Advanced VO2max: for when you complete L06 with power holding on the last interval. Classic long intervals: the most reliable VO2max stimulus. DAY TYPE: HARD. VO2max - level 7 of 10. 5x4 @ 115%. Structure: 12 min warm-up, 5 x (4 min @ 115% / 4 min @ 50%), 8 min cool-down. Coach notes: The classic VO2max session. If you fail the 4th, lower the bias by 3% rather than skipping the 5th. Estimated TSS: 63.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="720" PowerLow="0.45" PowerHigh="0.75">
            <textevent timeoffset="0" message="VO2max session. Warm up thoroughly and add two 15 s accelerations in the last 3 minutes."/>
            <textevent timeoffset="600" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <IntervalsT Repeat="5" OnDuration="240" OffDuration="240" OnPower="1.15" OffPower="0.50">
            <textevent timeoffset="0" message="GO! 4 min at 115%. Commit from the first pedal stroke."/>
            <textevent timeoffset="180" message="Last minute - hold the number."/>
            <textevent timeoffset="240" message="Recover - easy spin."/>
        </IntervalsT>
        <Cooldown Duration="480" PowerLow="0.55" PowerHigh="0.40">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Mixed L07 - Zone Pyramid Tempo-THR-VO2-THR-Tempo</name>\n    <category>HIIT</category>\n    <description>PICK THIS WHEN: Hard day touching every zone. A good test of all-round fitness. DAY TYPE: Medium to hard. Mixed - level 7 of 10. Zone Pyramid Tempo-THR-VO2-THR-Tempo. Structure: 10 min warm-up, 7 min @ 85%, 4 min @ 60%, 7 min @ 100%, 4 min @ 55%, 4 min @ 115%, 4 min @ 55%, 7 min @ 100%, 3 min @ 60%, 5 min @ 85%, 5 min cool-down. Coach notes: Tempo, threshold, VO2max and back down. Notice how each zone feels different. Estimated TSS: 63.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.75">
            <textevent timeoffset="0" message="Mixed session today. Warm up progressively."/>
            <textevent timeoffset="480" message="2 minutes to the main set. Lift the effort slightly."/>
        </Warmup>
        <SteadyState Duration="420" Power="0.85">
            <textevent timeoffset="0" message="Tempo: 7 min at 85%. Controlled, rhythmic, not hard."/>
        </SteadyState>
        <SteadyState Duration="240" Power="0.60">
            <textevent timeoffset="0" message="Recover: 4 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="420" Power="1.00">
            <textevent timeoffset="0" message="7 min at 100% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="360" message="Last minute - hold the number."/>
        </SteadyState>
        <SteadyState Duration="240" Power="0.55">
            <textevent timeoffset="0" message="Recover: 4 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="240" Power="1.15">
            <textevent timeoffset="0" message="GO! 4 min at 115%."/>
            <textevent timeoffset="180" message="Last minute. Hold on."/>
        </SteadyState>
        <SteadyState Duration="240" Power="0.55">
            <textevent timeoffset="0" message="Recover: 4 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="420" Power="1.00">
            <textevent timeoffset="0" message="7 min at 100% - threshold. Pace it like a time trial."/>
            <textevent timeoffset="360" message="Last minute - hold the number."/>
        </SteadyState>
        <SteadyState Duration="180" Power="0.60">
            <textevent timeoffset="0" message="Recover: 3 min easy. Drink."/>
        </SteadyState>
        <SteadyState Duration="300" Power="0.85">
            <textevent timeoffset="0" message="Tempo: 5 min at 85%. Controlled, rhythmic, not hard."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Coach Library (seblambla/zwift-workouts-library)</author>\n    <name>Over-Unders L05 - 2x15 (92/102) 2+1</name>\n    <category>Threshold</category>\n    <description>PICK THIS WHEN: Your weekly over-under session once sweet spot L04-L05 feels comfortable. Long unders: closer to a hard climb with attacks. DAY TYPE: HARD. Over-Unders - level 5 of 10. 2x15 (92/102) 2+1. Structure: 10 min warm-up, 5 x (2 min @ 92% / 1 min @ 102%), 5 min @ 55%, 5 x (2 min @ 92% / 1 min @ 102%), 10 min @ 60%, 5 min cool-down. Coach notes: Two long blocks. Patience: the fifth over of each block is the one that counts. The over creates lactate, the under trains your body to clear it while still working - never coast after an over. Estimated TSS: 63.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.45" PowerHigh="0.80">
            <textevent timeoffset="0" message="Over-under session. Warm up properly - the first block starts at the top of sweet spot."/>
            <textevent timeoffset="480" message="2 minutes to the first block. Lift the effort slightly."/>
        </Warmup>
        <IntervalsT Repeat="5" OnDuration="120" OffDuration="60" OnPower="0.92" OffPower="1.02">
            <textevent timeoffset="0" message="UNDER: 2 min at 92%. Hold it - this is still work, no coasting."/>
            <textevent timeoffset="120" message="OVER: 1 min at 102%. Push, then settle straight back to the under."/>
        </IntervalsT>
        <SteadyState Duration="300" Power="0.55">
            <textevent timeoffset="0" message="Recover: 5 min easy. Drink."/>
        </SteadyState>
        <IntervalsT Repeat="5" OnDuration="120" OffDuration="60" OnPower="0.92" OffPower="1.02">
            <textevent timeoffset="0" message="UNDER: 2 min at 92%. Hold it - this is still work, no coasting."/>
            <textevent timeoffset="120" message="OVER: 1 min at 102%. Push, then settle straight back to the under."/>
        </IntervalsT>
        <SteadyState Duration="600" Power="0.60">
            <textevent timeoffset="0" message="Main set done. 10 min of easy Zone 2 to finish."/>
        </SteadyState>
        <Cooldown Duration="300" PowerLow="0.60" PowerHigh="0.45">
            <textevent timeoffset="0" message="Well done. Cool down easy."/>
        </Cooldown>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run 400m Repeats</name>\n    <category>VO2 Max</category>\n    <description>Six to eight 400m repeats at 5K race pace (about 1.18x threshold pace) with 90 seconds of easy jogging between each. Builds speed and VO2 max capacity. Start controlled; if the last rep is much slower than the first, you started too fast.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="8" OnDuration="100" OffDuration="90" OnPower="1.18" OffPower="0.75"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run 1K Threshold Intervals</name>\n    <category>Threshold</category>\n    <description>Five 1K intervals at 10K race effort (about 1.05x threshold pace) with two minutes of easy recovery. Raises lactate threshold and teaches race-effort pacing. Each rep should feel comfortably hard.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="5" OnDuration="300" OffDuration="120" OnPower="1.05" OffPower="0.75"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Pyramid Intervals</name>\n    <category>VO2 Max</category>\n    <description>Pyramid session: 40s, 80s, 120s, 160s, 120s, 80s, 40s at 5K pace (about 1.18x threshold pace) with equal-time easy jogs between. Progressively builds and releases intensity.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="1" OnDuration="40" OffDuration="40" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="80" OffDuration="80" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="120" OffDuration="120" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="160" OffDuration="160" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="120" OffDuration="120" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="80" OffDuration="80" OnPower="1.18" OffPower="0.75"/>
        <IntervalsT Repeat="1" OnDuration="40" OffDuration="40" OnPower="1.18" OffPower="0.75"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Continuous Tempo</name>\n    <category>Tempo</category>\n    <description>25 minutes of sustained running at lactate threshold pace (1.0x threshold pace, 10K to half marathon effort). The single most effective session for running economy. Comfortably hard: short sentences only.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.88"/>
        <SteadyState Duration="1500" Power="1.0"/>
        <Cooldown Duration="300" PowerLow="0.8" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Tempo Intervals</name>\n    <category>Tempo</category>\n    <description>Four 9-minute intervals at threshold pace (1.0x threshold pace) with two minutes of easy jogging between. Threshold volume in manageable segments.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.88"/>
        <IntervalsT Repeat="4" OnDuration="540" OffDuration="120" OnPower="1.0" OffPower="0.78"/>
        <Cooldown Duration="300" PowerLow="0.8" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Easy Long Run</name>\n    <category>Base</category>\n    <description>80 minutes at fully conversational easy pace (about 0.78x threshold pace). Builds aerobic base, fat metabolism and time-on-feet resilience. If you cannot hold a full conversation, slow down.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.65" PowerHigh="0.78"/>
        <SteadyState Duration="4800" Power="0.78"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Negative Split Long</name>\n    <category>Base</category>\n    <description>Long run of 30 minutes easy (about 0.78x threshold pace) followed by 30 minutes at a controlled marathon-pace effort (about 0.95x). Teaches pacing discipline; the first half should feel almost too easy.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.65" PowerHigh="0.78"/>
        <SteadyState Duration="1800" Power="0.78"/>
        <SteadyState Duration="1800" Power="0.95"/>
        <Cooldown Duration="300" PowerLow="0.8" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Marathon Pace Long</name>\n    <category>Race Prep</category>\n    <description>40 minutes easy (about 0.8x threshold pace) then 25 minutes at goal marathon pace (about 0.93x threshold pace). Used 8-12 weeks before a marathon to develop pace feel. Demanding: allow extra recovery after.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.65" PowerHigh="0.8"/>
        <SteadyState Duration="2400" Power="0.8"/>
        <SteadyState Duration="1500" Power="0.93"/>
        <Cooldown Duration="300" PowerLow="0.8" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Hill Repeats</name>\n    <category>HIIT</category>\n    <description>Eight 45-second hill sprints at about 1.25x threshold pace with a 135-second walk-down recovery. Builds leg strength, power and running form. Drive knees and arms; do not rush the walk-down.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="900" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="8" OnDuration="45" OffDuration="135" OnPower="1.25" OffPower="0.65"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Yasso 800s</name>\n    <category>Race Prep</category>\n    <description>Ten 800m repeats at goal marathon pace (about 0.93x threshold pace) with equal-time easy jog recovery (classic Yasso 800s). Marathon-specific endurance; aim for even pacing across all ten.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="10" OnDuration="180" OffDuration="180" OnPower="0.93" OffPower="0.7"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run 30/30 Intervals</name>\n    <category>HIIT</category>\n    <description>Fifteen rounds of 30 seconds hard (about 1.3x threshold pace) and 30 seconds easy (about 0.75x). Short and sharp speed session; stop early if form breaks down.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="15" OnDuration="30" OffDuration="30" OnPower="1.3" OffPower="0.75"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Fartlek</name>\n    <category>HIIT</category>\n    <description>Ten rounds of 60 seconds at about 1.15x threshold pace alternating with 60 seconds easy at 0.8x. Unstructured speed play in a controlled session.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="10" OnDuration="60" OffDuration="60" OnPower="1.15" OffPower="0.8"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Progression Run</name>\n    <category>Tempo</category>\n    <description>15 minutes easy (0.78x), 15 minutes moderate (0.88x), 10 minutes at threshold pace (1.0x). Each block faster than the last; teaches controlled pace build-up.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.65" PowerHigh="0.78"/>
        <SteadyState Duration="900" Power="0.78"/>
        <SteadyState Duration="900" Power="0.88"/>
        <SteadyState Duration="600" Power="1.0"/>
        <Cooldown Duration="300" PowerLow="0.8" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run 6x800 VO2max</name>\n    <category>VO2 Max</category>\n    <description>Six 800m intervals at about 1.2x threshold pace with equal-time easy jog recovery. VO2 max session. Structure adopted from onekrasov/training-lib (intervals.icu), whose README permits adoption to other platforms.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.7" PowerHigh="0.85"/>
        <IntervalsT Repeat="6" OnDuration="170" OffDuration="170" OnPower="1.2" OffPower="0.72"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Run Strides</name>\n    <category>Technique</category>\n    <description>Six 20-second strides at about 1.35x threshold pace with 100 seconds of easy jogging between, after an easy warm-up. Loosens up stride and cadence; stay relaxed, do not sprint flat out.</description>\n    <sportType>run</sportType>\n    <tags>\n    </tags>\n    <workout>\n<Warmup Duration="600" PowerLow="0.65" PowerHigh="0.78"/>
        <IntervalsT Repeat="6" OnDuration="20" OffDuration="100" OnPower="1.35" OffPower="0.75"/>
        <Cooldown Duration="300" PowerLow="0.75" PowerHigh="0.6"/>\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>Ramp Test Lite</name>\n    <category>Test</category>\n    <subcategory>Power Ramp</subcategory>\n    <description>Gentler ramp test with 3% steps per minute instead of 6%, for beginners and lighter athletes. Ride until exhaustion; 75% of the power held in the last full minute is your new FTP.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n        <SteadyState Duration="300" Power="0.46" />\n        <SteadyState Duration="60" Power="0.49" />\n        <SteadyState Duration="60" Power="0.52" />\n        <SteadyState Duration="60" Power="0.55" />\n        <SteadyState Duration="60" Power="0.58" />\n        <SteadyState Duration="60" Power="0.61" />\n        <SteadyState Duration="60" Power="0.64" />\n        <SteadyState Duration="60" Power="0.67" />\n        <SteadyState Duration="60" Power="0.70" />\n        <SteadyState Duration="60" Power="0.73" />\n        <SteadyState Duration="60" Power="0.76" />\n        <SteadyState Duration="60" Power="0.79" />\n        <SteadyState Duration="60" Power="0.82" />\n        <SteadyState Duration="60" Power="0.85" />\n        <SteadyState Duration="60" Power="0.88" />\n        <SteadyState Duration="60" Power="0.91" />\n        <SteadyState Duration="60" Power="0.94" />\n        <SteadyState Duration="60" Power="0.97" />\n        <SteadyState Duration="60" Power="1.00" />\n        <SteadyState Duration="60" Power="1.03" />\n        <SteadyState Duration="60" Power="1.06" />\n        <SteadyState Duration="60" Power="1.09" />\n        <SteadyState Duration="60" Power="1.12" />\n        <SteadyState Duration="60" Power="1.15" />\n        <SteadyState Duration="60" Power="1.18" />\n        <SteadyState Duration="60" Power="1.21" />\n        <SteadyState Duration="60" Power="1.24" />\n        <SteadyState Duration="60" Power="1.27" />\n        <SteadyState Duration="60" Power="1.30" />\n        <SteadyState Duration="60" Power="1.33" />\n        <SteadyState Duration="60" Power="1.36" />\n        <SteadyState Duration="60" Power="1.39" />\n        <SteadyState Duration="60" Power="1.42" />\n        <SteadyState Duration="60" Power="1.45" />\n        <SteadyState Duration="60" Power="1.48" />\n        <SteadyState Duration="60" Power="1.51" />\n        <SteadyState Duration="60" Power="1.54" />\n        <SteadyState Duration="60" Power="1.57" />\n        <SteadyState Duration="60" Power="1.60" />\n        <SteadyState Duration="60" Power="1.63" />\n    </workout>\n</workout_file>`,
`<workout_file>\n    <author>Too Many Watts</author>\n    <name>8 Minute FTP Test</name>\n    <category>Test</category>\n    <description>Two 8-minute all-out efforts with 10 minutes of easy recovery between (CTS protocol). Ride each effort as hard as you can sustain for the full 8 minutes; 90% of the better average is your new FTP.</description>\n    <sportType>bike</sportType>\n    <tags>\n    </tags>\n    <workout>\n        <Warmup Duration="600" PowerLow="0.5" PowerHigh="0.7"/>\n        <IntervalsT Repeat="3" OnDuration="30" OffDuration="60" OnPower="1.05" OffPower="0.55"/>\n        <SteadyState Duration="300" Power="0.6"/>\n        <FreeRide Duration="480" FlatRoad="0"/>\n        <SteadyState Duration="600" Power="0.5"/>\n        <FreeRide Duration="480" FlatRoad="0"/>\n        <Cooldown Duration="600" PowerLow="0.55" PowerHigh="0.4"/>\n    </workout>\n</workout_file>`
];

export { workouts };
